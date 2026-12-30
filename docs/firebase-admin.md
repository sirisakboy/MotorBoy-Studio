# Optional Firebase Admin SDK

MotorBoy Studio initializes Firebase Admin on local Node server startup when configured, and Firebase-backed server handlers can initialize it lazily when invoked. This is server-only; it does not add Firebase client sign-in, Firestore sync, or public Firebase routes. Initialization and token/storage helpers live in `core/integrations/firebase-admin.js` and use the modular Firebase Admin SDK.

## Credentials

Use one of these credential methods:

- **Local service-account file:** set `FIREBASE_ADMIN_SERVICE_ACCOUNT_PATH` to a JSON file outside the repository. The default project ID is read from that file; optionally set `FIREBASE_ADMIN_PROJECT_ID` to require an exact project match.
- **Serverless secret:** set `FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON` to the full JSON value in the platform's server-only secret store. Optionally set `FIREBASE_ADMIN_PROJECT_ID` to validate its project ID.
- **Legacy server secrets:** set `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`, and `FIREBASE_ADMIN_PRIVATE_KEY`.
- **Google Cloud workload identity:** set `FIREBASE_ADMIN_PROJECT_ID` and leave all service-account credentials unset to use Application Default Credentials.

Do not configure more than one credential source. A local service-account file and inline JSON cannot both be set; file/JSON credentials cannot be mixed with the legacy email/private-key pair. If present, `FIREBASE_ADMIN_PROJECT_ID` must match the credential's project ID.

Do not commit the service-account JSON or place it under `assets/`, `public/`, or another static directory. The common `serviceAccountKey*.json` and `firebase-service-account*.json` filenames are ignored by Git. Grant the service identity only the Firebase permissions the server needs, and rotate/revoke its key if it is exposed. The initializer returns safe status reasons and never includes key material or file contents in errors.
