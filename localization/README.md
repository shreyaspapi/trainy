# Translations

Trainy is in English plus ten Indian languages: Hindi, Bengali, Marathi, Telugu,
Tamil, Gujarati, Kannada, Malayalam, Punjabi and Odia (`languages.json`).
Both apps share this one catalog. **The key is the English text itself**, so
the English stays readable in the code.

```
localization/
  languages.json            the languages besides English
  keys.json                 every English key, per platform (ios, android)
  notes.json                context for translators, by key (optional)
  translations/<code>.json   English key -> translation
  sources/*.json            keys found per area while marking up the code
  ios/<code>.lproj/         generated: Localizable.strings, InfoPlist.strings
```

After changing keys or translations, run `node tools/l10n/build.mjs`. It writes
the iOS `.strings`, Android's `res/values*/strings_l10n.xml` and
`app/trainy/l10n/L10nIds.kt`, and lists what is still untranslated. A missing
translation shows the English.

## Placeholders

Keys use the iOS format, on both platforms:

| Value | In the key | Example |
|---|---|---|
| text (String) | `%@` | `Arrives in %@` |
| whole number (Int, Long) | `%lld` | `%lld coaches` |
| decimal | `%.1f` (any precision), `%lf` for SwiftUI's default | `%.1f km` |
| a literal percent sign | `%%` | |

A translation may reorder them with positions: `%2$@ … %1$@`. The builder
drops a translation whose placeholders don't match the key's.

## In code

**iOS (SwiftUI).** A string literal passed straight to SwiftUI is already a
key: `Text("Close")`, `Button("Add")`, `Label("Share", systemImage: …)`,
`Toggle`, `Section`, `TextField`, `navigationTitle`, `alert`, `Link`,
`accessibilityLabel` and so on. `Text("Arrives in \(eta)")` looks up
`Arrives in %@` (`%lld` for an Int, `%lf` for a Double). Nothing to change there.

A `String` is shown as it is: `Text(title)` where `title: String` is never
translated. Translate it where the string is made:
`String(localized: "Arrives in \(eta)")` (same keys as above; interpolate only
String, Int or Double values). In TrainyCore, which also builds on Linux, use
`tr("Arrives in %@", eta)` instead.

**Android.** Text goes through `tr` from `app.trainy.core`:

```kotlin
Text(tr("Add to My Trains"))
Text(tr("Arrives in %@", eta))
Text(tr("%lld coaches", formation.size))
```

`tr` reads the app's language each time, so a value that lives in an object,
an enum or a top-level `val` should be a getter (`val title get() = tr("…")`),
not a value worked out once. `const val` can't call `tr`.

**Not translated:** train and station names, station codes, PNRs and numbers on
their own, brand names (Trainy, Apple, Google, IRCTC), sample data, log lines,
keys, URLs, SF Symbol names, IDs, analytics and debug text.

## How the apps load them

- **Android:** `TrainyApplication` points `L10n.lookup` at the generated
  resources. `generateLocaleConfig` lists the languages in Android's per-app
  language setting (Android 13 and later); older phones follow the phone's language.
- **iOS:** SwiftUI reads `Bundle.main`'s `Localizable.strings`, and
  `AppLocalization.install()` points `tr` at the same table. SwiftPM can't put
  `.lproj` folders in the app bundle, so the TestFlight workflow copies
  `localization/ios/*.lproj` into the app and the widget extension before
  signing. Local xtool builds stay in English. `CFBundleLocalizations` in both
  Info.plists lists the languages for the iOS per-app language setting.
