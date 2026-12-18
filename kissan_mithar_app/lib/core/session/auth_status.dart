import 'package:flutter/foundation.dart';

enum AuthStatus {
  /// The saved login has not been read yet (first moments of the splash screen).
  unknown,
  signedIn,

  /// Logged in, but the first-run steps (the farmer's name) are not finished yet.
  onboarding,
  signedOut,
}

/// Whether a farmer is logged in on this phone. The router listens to it: when the session
/// ends (logout, or ended by the server) every screen goes back to the start.
final ValueNotifier<AuthStatus> authStatus = ValueNotifier<AuthStatus>(AuthStatus.unknown);

/// Whether a language was chosen on this phone (it is kept after logout), so a returning
/// farmer goes straight to the mobile number step in their language.
final ValueNotifier<bool> languageChosen = ValueNotifier<bool>(false);

/// Screens a logged-out farmer may see: the splash and the login steps.
const Set<String> publicLocations = {'/', '/language', '/auth/phone', '/auth/otp'};

/// Login steps a logged-in farmer is taken past. (Not the code screen: the moment the code is
/// accepted the farmer is logged in, and that screen moves on to the next step itself.)
const Set<String> loginLocations = {'/language', '/auth/phone'};

/// The first-run steps after login. (A farmer who just finished one moves on by itself.)
const Set<String> onboardingLocations = {'/onboarding/name', '/onboarding/location'};

/// The screen of a first-run step the server names (NAME, LOCATION).
String onboardingPathFor(String? step) => step == 'LOCATION' ? '/onboarding/location' : '/onboarding/name';

/// The first-run step to resume (set when the saved or server step is known).
String onboardingStart = '/onboarding/name';

/// Where the app opens after the splash screen.
String startLocation(AuthStatus status, {required bool languageChosen}) {
  switch (status) {
    case AuthStatus.signedIn:
      return '/home';
    case AuthStatus.onboarding:
      return onboardingStart;
    case AuthStatus.unknown:
    case AuthStatus.signedOut:
      return languageChosen ? '/auth/phone' : '/language';
  }
}

/// Where the router should send the farmer instead of [location], or null to stay.
String? authRedirect(AuthStatus status, String location, {bool languageChosen = false}) {
  switch (status) {
    case AuthStatus.unknown:
      // Only the splash screen until the saved login is read (it then picks where to go).
      return location == '/' ? null : '/';
    case AuthStatus.signedOut:
      if (publicLocations.contains(location)) return null;
      return languageChosen ? '/auth/phone' : '/language';
    case AuthStatus.onboarding:
      if (location == '/' || location == '/auth/otp' || onboardingLocations.contains(location)) return null;
      return onboardingStart;
    case AuthStatus.signedIn:
      return loginLocations.contains(location) ? '/home' : null;
  }
}
