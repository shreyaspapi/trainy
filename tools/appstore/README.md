# App Store Connect setup

Scripts that set Trainy up in App Store Connect through the [App Store Connect API](https://developer.apple.com/documentation/appstoreconnectapi): bundle IDs and capabilities, the listing, price and availability, the three purchases, screenshots, and the review submission.

Every command reads what already exists and changes only what is missing or different, so running a command again is safe. `--dry-run` reads everything and prints the changes it would make, without making them.

Request shapes follow the App Store Connect API 4.6.1 OpenAPI spec (from Apple's [specification download](https://developer.apple.com/sample-code/app-store-connect/app-store-connect-openapi-specification.zip)). Each command file lists the endpoints it uses and links to Apple's page for them.

## Setup

```sh
cd tools/appstore
npm install
```

Create an API key in App Store Connect under Users and Access > Integrations > App Store Connect API. A team key with the **Admin** role is simplest, because it covers bundle IDs as well as the app and its purchases. Download the `AuthKey_XXXX.p8` file once, keep it outside the repository, and set:

| Variable | Value |
|---|---|
| `ASC_KEY_ID` | The key ID, e.g. `2X9R4HXF34` |
| `ASC_ISSUER_ID` | The issuer ID shown above the keys list |
| `ASC_KEY_PATH` | Path to the `.p8` file |
| `ASC_CONTACT_PHONE` | Phone number for App Review contact details (`metadata`; skipped with a warning if unset) |

The scripts sign a 19-minute ES256 token. They never print the key, the token, an `Authorization` header or the pre-signed upload URLs. Log lines show only methods, resource types, ids and states.

## Commands

Run from the repository root (or `npm run asc -- <command>` inside this folder):

```sh
node tools/appstore/index.js <command> [--dry-run] [options]
```

| Command | What it does |
|---|---|
| `check` | Prints the app (id, name, bundle ID, primary locale), its versions and their states, the In-App Purchases and subscriptions, and review submissions. If Apple refuses a read because of a missing agreement, it prints Apple's error code. Read-only. |
| `bundle-ids` | Makes sure `in.co.trainy.app` ("Trainy") and `in.co.trainy.app.widgets` ("Trainy Widgets") exist for iOS. Turns on Sign in with Apple (as the primary App ID), Push Notifications, App Groups and In-App Purchase for the app, and App Groups for the widgets. |
| `metadata` | Content rights (uses third-party content). App info: subtitle, privacy policy URL, categories Travel and Navigation. Age rating: every answer None or No, so 4+. Version 1.0: description, keywords and promotional text from `listing.json`, plus support URL, marketing URL, copyright and manual release. App Review contact and notes. Free price with India as the base territory, available in every territory. |
| `iap --review-shot <png>` | Journey Pass (consumable, ₹49), Lifetime (non-consumable, ₹2,999) and the "Trainy Pro" group with the Season Ticket (1 year, ₹999, equalized prices for every territory). Covers prices, availability in all territories, the en-US name and description, review notes, Family Sharing off, and the review screenshot. |
| `screenshots --dir <folder>` | Replaces the en-US screenshot sets of version 1.0 with the PNGs in the export folder, in file-name order (details below). `--header <png>` and `--search <png>` also place the product page header and search results artwork. |
| `submit [--build N]` | Picks build N (or the newest VALID build), sets `usesNonExemptEncryption=false` if it's unset, and attaches the build to 1.0. Then it creates (or reuses) a review submission with the version and the purchases, and submits it. `--draft` stops before submitting, and `--version-only` leaves the purchases out. |
| `status` | Shows build processing states, each version and its build, review submissions with their items, and the state of each purchase. Read-only. |

Every command accepts `--version <x.y>` (default `1.0`).

### Suggested order

1. `check` makes sure the key works and shows what exists.
2. `bundle-ids`
3. **In the web UI:** create the app record (Apps > + > New App, bundle ID `in.co.trainy.app`, primary language English (U.S.)). The API can't create apps.
4. `metadata`
5. `iap --review-shot review.png`. This needs the Paid Apps agreement (see below).
6. `screenshots --dir "<export folder>"`
7. Upload a build (the GitHub Actions Mac workflow), then run `status` until it shows `VALID`.
8. **In the web UI:** fill in App Privacy. The API has no endpoint for it.
9. `submit --draft`, check the draft, then `submit`.

### Screenshot folders

`--dir` must hold the design export's subfolders. Each PNG's size is checked before anything is uploaded. A set with the same files (compared by MD5) in the same order is left alone. Otherwise the new files are uploaded first, then the old screenshots that are not reused are deleted, so a failed upload leaves the old set in place. Screenshots already in the set with the same MD5 are kept as they are. A set holds at most 10, so when the new files would not fit next to the old ones, just enough old ones are deleted first.

| Folder | Display type | Accepted sizes |
|---|---|---|
| `2 iPhone 6.3 inch REQUIRED (1206x2622)` | `APP_IPHONE_61` | 1206x2622, 1179x2556 |
| `1 iPhone 6.9 inch (1320x2868)` | `APP_IPHONE_67` | 1320x2868, 1290x2796, 1260x2736 |
| `3 iPad 13 inch (2752x2064)` | `APP_IPAD_PRO_3GEN_129` | 2064x2752, 2048x2732 (either orientation) |

The header and search results artwork go through the App Asset Library, which Apple added in API 4.5. The image is uploaded with category `CREATIVE_ASSETS` and placed on the en-US version localization as `PRODUCT_PAGE_HEADER_ASSET` or `APP_STORE_SEARCH_RESULTS_ASSET`, in every iPhone and iPad placement group whose spec accepts the image. Apple reports the groups and specs in `GET /v1/appAssetLibraryRefData`. The header is 3840x1646 and the search results art is 3:2 (for example 3840x2560); neither may have an alpha channel. These assets show on iOS 27 and later.

## What has to be done in the web UI

- **App record.** There is no `POST /v1/apps`.
- **App Group.** The identifier `group.in.co.trainy.app` can't be created through this API, and the API can't assign it to an App ID either. `bundle-ids` only turns on the App Groups capability. Create the group in the developer portal (Certificates, Identifiers & Profiles > Identifiers > App Groups) and assign it to both App IDs. Alternatively, Xcode automatic signing does both.
- **App Privacy.** The data collection questions and the privacy "nutrition label" have no API.
- **Agreements, tax and banking.** Paid In-App Purchases need the Paid Apps agreement to be active. The API has no agreements resource. When an agreement is missing, other calls fail with `FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED`, which `check` prints.
- **EU trader status (Digital Services Act).** This is needed to be available in the EU. Declare it under Business.
- **"Make available in new territories".** `metadata` turns it on when it creates the availability record. If a record already exists with it off, the API can't change it.
- **First In-App Purchases.** Apple's [Managing In-App Purchases](https://developer.apple.com/documentation/appstoreconnectapi/managing-in-app-purchases) page says the first In-App Purchase must be submitted with an app version through appstoreconnect.apple.com. `submit` still tries to put the purchases in the same review submission as the version, using `inAppPurchaseVersion`, `subscriptionVersion` and `subscriptionGroupVersion` items. If Apple refuses, `submit` stops before submitting and prints the steps: open each purchase, click Add for Review, choose the existing draft, then Submit for Review.

## Tests

```sh
npm test            # node --test: JWT claims, request building, planning, every command against a fake API
npm run typecheck   # tsc --checkJs
```

The command tests run each command against a fake App Store Connect. When everything already matches, a command must write nothing. When something differs, it must write exactly the expected requests.
