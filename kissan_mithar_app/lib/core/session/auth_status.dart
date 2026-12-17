import 'package:flutter/foundation.dart';

enum AuthStatus {
  /// The saved login has not been read yet (first moments of the splash screen).
  unknown,
  signedIn,
  signedOut,
}

/// Whether a farmer is logged in on this phone. The router listens to it: when the session
/// ends (logout, or ended by the server) every screen goes back to the start.
final ValueNotifier<AuthStatus> authStatus = ValueNotifier<AuthStatus>(AuthStatus.unknown);

/// Screens a logged-out farmer may see: the splash and the login steps.
const Set<String> publicLocations = {'/', '/language', '/auth/phone', '/auth/otp'};

/// Login steps a logged-in farmer is taken past. (Not the code screen: the moment the code is
/// accepted the farmer is logged in, and that screen moves on to the next step itself.)
const Set<String> loginLocations = {'/language', '/auth/phone'};

/// Where the router should send the farmer instead of [location], or null to stay.
String? authRedirect(AuthStatus status, String location) {
  switch (status) {
    case AuthStatus.unknown:
      // Only the splash screen until the saved login is read (it then picks home or language).
      return location == '/' ? null : '/';
    case AuthStatus.signedOut:
      return publicLocations.contains(location) ? null : '/language';
    case AuthStatus.signedIn:
      return loginLocations.contains(location) ? '/home' : null;
  }
}
