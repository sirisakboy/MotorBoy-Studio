# MotorBoy product keys and one-install activation

Studio now has a dedicated product-key manager and activation service. This is not an API-token scope or a generic data API: `MBK1-…` codes can only activate a product license or check its status.

## What the key does

- A server-verified Owner creates a key in the signed-in Studio dialog under **Product license keys**. Invited Staff cannot manage product keys. Use a separate key for each sale/product installation and choose its product ID (for example, `motorboy`).
- Keys contain 128 bits of random Crockford Base32 data. Studio shows the full code once and stores only its SHA-256 verifier plus a short display prefix.
- On first activation, the Android product sends the code and an Android Keystore P-256 public key to Studio over HTTPS. A Postgres RPC atomically binds the license to the SHA-256 fingerprint of that key; simultaneous attempts from different devices cannot both win.
- The client key pair is per app installation, not a guaranteed hardware serial. Android Keystore marks the private key non-exportable and uses secure hardware when the device provides it. Studio stores the public-key fingerprint, not an IMEI, serial number, raw public key, or other hardware identifier.
- A successful activation returns a signed receipt. The product verifies it with a pinned Studio public key and can use it offline without an expiry. The private signing key stays in Studio.
- There is deliberately **no unpair/reset operation**. If the app installation or Keystore key is lost, issue a new product key for the replacement installation. Revoke the old key when possible.

Offline receipts are intentionally indefinite per the selected policy. Revoking a key blocks new activation and the next online check, but cannot remotely disable a product that remains offline forever. The product must check when it has a connection and enforce a revoked response.

## Studio setup

1. Apply `migrations/0012_studio_product_licenses.sql` after `0011_studio_api_tokens.sql` and the existing `0010_external_integrations.sql` (which provides the distributed rate-limit RPC).
2. Configure the existing server-only Supabase values: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `MOTORBOY_OWNER_EMAILS`. Never expose the service-role key.
3. Create an ECDSA P-256 signing pair in a secure operator environment:

   ```sh
   openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:prime256v1 -out studio-product-license-private.pem
   openssl pkey -in studio-product-license-private.pem -pubout -out motorboy-product-license-public.pem
   ```

   Put the private PEM contents in the Studio server environment as `STUDIO_LICENSE_SIGNING_PRIVATE_KEY`. Embed only the public PEM in the Android product. Do not commit either PEM file. Keep the signing key stable: replacing it requires shipping the old and new public keys in the product so existing offline receipts remain verifiable.
4. Open the verified Owner account dialog and generate product keys. The server never offers a key reset action.

If migration, Supabase service-role storage, or the signing key is unavailable, activation fails closed. Key generation in Studio requires a verified Owner session; the product activation API is separate and does not use a branded backend API token.

## Studio administration API

All administration requests use the signed-in Supabase session as `Authorization: Bearer <session>`:

- `GET /api/product-licenses?action=list` — list metadata only; never returns the full key or verifier.
- `POST /api/product-licenses?action=create` with `{"productId":"motorboy","label":"Shop tablet 01"}` — creates a key and returns its full code once.
- `POST /api/product-licenses?action=revoke` with `{"id":"<license UUID>"}` — permanently revokes the key. It does not unpair it.

## Android product activation API

Base URL: `https://motorboy-studio-console.vercel.app`

The native Android client calls these endpoints with JSON over HTTPS and **without an `Origin` header**. They do not enable browser CORS.

### First activation

`POST /api/product-license/activate`

```json
{
  "licenseKey": "MBK1-XXXXX-XXXXX-XXXXX-XXXXX-XXXXXX",
  "devicePublicKey": "<base64url-without-padding of Android Keystore SPKI DER>",
  "nonce": "<base64url-without-padding of 32 random bytes>",
  "signature": "<base64url-without-padding of DER ECDSA signature>"
}
```

Generate a `secp256r1` / P-256 signing key in Android Keystore. Normalize the typed code to uppercase `MBK1-` plus groups of 5-5-5-5-6 Base32 characters. Compute `keyHash` as lowercase hex SHA-256 of that canonical UTF-8 string, then sign this exact UTF-8 message using `SHA256withECDSA`:

```text
motorboy-product-license-activate-v1\n<keyHash>\n<nonce>
```

The server verifies the signature, binds the key to the public-key fingerprint, and returns `activationReceipt`, `licenseId`, `productId`, `deviceKeyId`, `pairedAt`, and `offlineAllowed: true`. The signed receipt payload includes `requestNonce`; before accepting the online response, require it to equal the nonce just sent. It does not return the submitted product key.

### Online status check

When connectivity is available, call `POST /api/product-license/check` with the saved receipt's `licenseId`, the same Keystore public key, a fresh 32-byte nonce, and a signature over:

```text
motorboy-product-license-check-v1\n<licenseId>\n<deviceKeyId>\n<nonce>
```

`deviceKeyId` is lowercase hex SHA-256 of the public key's canonical SPKI DER. A valid paired installation receives a fresh signed receipt; require its signed `requestNonce` to match the fresh nonce used for this check so a captured older success response cannot masquerade as a new online check. A revoked key returns `403 product_key_revoked`; a different device returns `409 product_key_bound_to_another_device`. No product key needs to be saved or resent after initial activation.

### Receipt verification

The receipt format is `mblic1.<payload-base64url>.<signature-base64url>`. Verify the ECDSA signature over the UTF-8 bytes `mblic1.<payload-base64url>` with the **pinned public key embedded in the app**. Also require the payload's `type` to be `motorboy-product-license`, `version` to be `1`, `productId` to match the product's compiled-in ID, and `deviceKeyId` to match the current Android Keystore public key fingerprint. On an online response, additionally require signed `requestNonce` to equal that request's nonce; for cached offline use, this nonce is historical and is not a freshness test. Do not treat a receipt as valid solely because it parses as JSON.

Minimal Kotlin primitives for the client implementation:

```kotlin
val generator = KeyPairGenerator.getInstance("EC", "AndroidKeyStore")
generator.initialize(
    KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
        .setUserAuthenticationRequired(false)
        .build()
)
val pair = generator.generateKeyPair()
val publicKeyB64 = Base64.encodeToString(
    pair.public.encoded,
    Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
)

val signer = Signature.getInstance("SHA256withECDSA")
signer.initSign(pair.private) // Android Keystore private key
signer.update(message.toByteArray(Charsets.UTF_8))
val signatureB64 = Base64.encodeToString(
    signer.sign(),
    Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
)
```

Store the receipt in app-private storage and retain the private key in Android Keystore. Do not store the typed product key. Verify the receipt and current device-key fingerprint before allowing offline use; check online again when available so the product can observe revocation.

## Security and recovery limits

- Activation codes are random bearer secrets, not reversible encrypted payloads. HTTPS protects transit; Studio stores only a hash; the offline receipt is digitally signed.
- The key is bound to one Android Keystore installation. Hardware-backed protection depends on the Android device. This does not identify a physical handset with a universal hardware serial.
- Clearing/uninstalling the app or losing its Keystore key can make a bound key unusable. Because reset was disabled, issue a replacement code; do not attempt to reassign the old one.
- An offline signed receipt cannot receive revocation updates until the product connects. A modified client can bypass client-side checks; this is a license gate, not DRM or proof that arbitrary client code is untampered.
- Activation is rate-limited through the existing distributed Supabase limiter. Only the purpose-built activate/check methods are exposed; no worker, arbitrary SQL, or generic CRUD route is added.
