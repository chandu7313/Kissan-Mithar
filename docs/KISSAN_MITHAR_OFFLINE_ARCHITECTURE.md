# Kissan Mithar offline architecture

How the app behaves without internet, on weak networks, and when the server is down.

## 1. Detecting the network

`lib/core/network/connection_status.dart` (`ConnectionMonitor`) is the one place that decides whether the app is online:
- The phone's connectivity flag (mobile data, Wi-Fi, none) is only a first hint.
- **Real reachability:** the app checks it can reach the API host (5 s timeout) and checks again every 5 s while offline. This catches "Wi-Fi without internet" and "mobile data on, no signal".
- Request failures are classified by `NetworkClient`:
  - no connection or timeout → `NetworkFailure`;
  - server errors → `ServerFailure`;
  - server errors (5xx) are retried with backoff, except for requests marked `noRetry` (anything the farmer must decide to repeat).

## 2. What the farmer sees and hears

The offline message, in the app language (native-speaker review required):

| | Message |
|---|---|
| te | ఇంటర్నెట్ కనెక్షన్ లేదు. దయచేసి మొబైల్ డేటా లేదా Wi-Fi ఆన్ చేయండి. |
| en | No internet connection. Please turn on mobile data or Wi-Fi. |
| hi | इंटरनेट कनेक्शन उपलब्ध नहीं है। कृपया मोबाइल डेटा या Wi-Fi चालू करें। |
| kn | ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಮೊಬೈಲ್ ಡೇಟಾ ಅಥವಾ Wi-Fi ಆನ್ ಮಾಡಿ. |

- **Banner:** `ConnectionBanner` is a friendly banner at the top of screens while offline. It disappears when the connection returns.
- **Voice:** the same sentence is a bundled voice clip (`network.offline`), so it plays offline.
- **Retry:** screens that need the network show **Try again**, and never spin forever.

## 3. Rules per action

| Action | Offline behaviour |
|---|---|
| Send OTP | Not sent. The app says there is no internet and offers retry; it never claims a code was sent. |
| Verify OTP | The entered code is kept; retry when online. |
| Name (speech) | Speech-to-text needs the network: the app explains this, keeps the screen, and offers typing. |
| Village (GPS lookup, lists, save) | Explained, Try again; nothing claimed as saved. The farmer's choice stays on screen. |
| Saving forms | One request at a time (buttons disabled while saving), so retries never duplicate. Success is shown only after the server confirms. |
| Signed in | The session is kept. Expired tokens are renewed when back online; the farmer is never logged out for being offline. |
| Voice guide | Bundled clips (and downloaded approved clips) play offline. New voice (for example a new name greeting) is skipped, and the plain welcome plays. |
| Cached content | Profile, farm records and saved greeting stay readable. Screens that show saved data mark it as possibly out of date where they show a sync time. |

## 4. Outstanding

- **"Slow network" notice:** not yet shown as a separate state; slow requests currently end in a timeout message.
- **"Backend unavailable" vs "no internet":** both currently use the reachability check. A distinct "our server is down, your internet is fine" message is planned.
- **Older service modules:** each should be checked for indefinite spinners and duplicate submissions.
- **Native-speaker review** of all offline strings.
