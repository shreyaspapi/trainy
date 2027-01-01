# Translator's guide

Trainy is a live train tracker for Indian Railways passengers: you add a train
by PNR or train number and follow it on a map, with platform, coach, delay and
alerts. Its readers are everyday rail travellers across India.

## Voice

- Simple, friendly, everyday language, the way people talk at a station, not
  formal or Sanskritised/literary words. If most people say the English word
  (platform, coach, berth, chart, PNR, live, app), write it in your script.
- Short. Buttons, tabs and chips have little room: keep them as short as the
  English, or shorter.
- Address the user politely but warmly (Hindi आप, not तू/तुम; the same register
  in other languages).
- Keep the meaning, not the word order. Rewrite freely so it reads naturally.
- Plain punctuation. No em dashes. Keep "·" separators, line breaks and
  sentence-ending style as in the English.

## Keep exactly as they are

- Placeholders: `%@`, `%lld`, `%d`, `%.1f`, `%%`. Every placeholder in the key
  must appear in the translation, exactly as many times. To change their order,
  number them: `%1$@`, `%2$@` (`%1$lld`, …).
- Brand and product names: Trainy, Apple, Google, IRCTC, iPhone, Android,
  Google Play, App Store, Sign in with Apple (use Apple's own translation of
  the button where your language has one).
- Train numbers, station codes (YPR, KCG), class codes (SL, 3A, 2A, 1A, CC, EC,
  2S), PNR numbers, times like 14:45, units like km and km/h when written as
  symbols.
- Western digits (0-9) for anything numeric.

## Terms

| English | Meaning in Trainy | Guidance |
|---|---|---|
| PNR | booking reference | keep "PNR" |
| Platform, PF | where the train stops | transliterate "platform"; PF stays PF |
| Coach | a carriage, e.g. C9, B2 | transliterate "coach" |
| Berth, Seat | your place in the coach | transliterate "berth"; "seat" as commonly said |
| Chart prepared | final reservation chart is out | the phrase railway users know (e.g. Hindi "चार्ट तैयार") |
| Waitlist, RAC, CNF | booking statuses | keep the codes; "Waitlist" as commonly said |
| Late, On time, Early | running status | short words |
| Running | a train currently on its journey | |
| My Trains | tab with the trains you follow | short tab name |
| Friends | tab with friends' trains | |
| Passport | tab/feature: your record of past journeys, distance, stats | translate the idea of a travel passport/journey book, short |
| Live Activity, Dynamic Island, Lock Screen, widget | iPhone features | Apple's own terms in your language |
| Live Update | Android's ongoing notification for the train | |
| Following / Follow | tracking a train in the app | |
| Ride in 3D, Ticket Run | the 3D ride and its mini game | translate "Ride in 3D"; keep "Ticket Run" |
| Alerts | notifications Trainy sends | |
