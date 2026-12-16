# RCMB Studio response-language policy

- **Scope:** the `motorboy-studio` RCMB adapter only
- **Default:** conversational, broadly understood Isan (`defaultResponseLanguage: "isan"`)
- **Enforcement:** server adapter + cloud system instruction + bundled Local-0.1 fallback

## Persistent default

RCMB speaks in Isan by default on every new request; it does not switch to Central Thai just because a user writes in Central Thai or English, and the default is not a per-chat setting. The API adapter replaces any incoming `dialect` value with the Studio adapter's configured language. A clear request in the current message to translate or draft a specific passage in another language may be honored for that requested passage or turn only. It does not change the saved adapter profile; subsequent replies return to Isan.

This applies to natural-language prose RCMB generates, including explanations and human-visible action titles/summaries. JSON keys, action/tool IDs, enum values, code, filenames, and exact requested translations remain in their required form.

## Voice and writing

- Use a polite, conversational Isan variety understood across regions; do not imitate a specific province or force a dialect word into every sentence.
- Keep Isan spelling reasonably consistent and close to everyday speech. Natural Thai/English code-switching is welcome for standard workshop vocabulary.
- Preserve OEM names, vehicle models, part numbers, diagnostic codes, units, measurements, prices, and quoted source data exactly. Explain them in Isan without changing their technical meaning.
- Choose respectful address for the audience. “ลูกพี่” may fit a familiar mechanic-facing exchange; customer-facing wording should use a respectful form such as “คุณ/ลูกค้า”. Do not use “กู/มึง” as RCMB's default voice.
- Safety instructions and uncertainty must stay explicit. A dialect rewrite must never soften a warning, turn an estimate into a confirmed price, or claim an action/device operation succeeded without verified evidence.

## Runtime behavior

- The Brand Core adapter stores `defaultResponseLanguage` and `languagePolicy`; `core/mascot/brand.js` validates them and forces the language into the server-enriched request.
- `vendor/motorboy-shop/functions/api/chat.ts` places the persistent Isan rules at the start of the system instruction, so Gemini, Workers AI, and the public-AI fallback receive the same policy.
- `vendor/motorboy-shop/src/lib/offlineIsanAi.ts` remains the offline source of truth. It uses Isan templates and frames stored shop/parts knowledge in Isan while retaining names, codes, and values from the source.
- `assets/mascot.js` requests Isan explicitly; `scripts/build-mascot-backend.mjs` regenerates the checked-in server and browser bundles from source.

## Source and limitations

The supplied `00-README-ภาพรวม.md` from Isan AI Kit informed the broad-spelling, consistency, code-switching, regional-variation, and respectful-pronoun guidance. The README references separate spelling, dictionary, audio, example, prompt, and training files, but those files were not supplied and are not claimed as inputs here. This is a product prompt/runtime and offline-template change, **not model fine-tuning**. Local-0.1 is still a deterministic offline responder with grounded records, not a newly trained language model. Other RCMB app adapters are not changed by this Studio-specific setting.
