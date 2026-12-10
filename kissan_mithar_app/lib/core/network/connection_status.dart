import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../constants/app_constants.dart';
import 'internet_probe_stub.dart' if (dart.library.io) 'internet_probe_io.dart';

/// Whether the phone can reach the internet right now (true = online).
///
/// - Mobile data or Wi-Fi turned off, or airplane mode: the phone tells us,
///   so this goes offline at once.
/// - Connected to a network with no internet behind it: a quick connection
///   test to our server catches it, and every request that fails to connect
///   asks for a fresh test.
/// - While offline it tests again every few seconds, so the message clears
///   by itself when the internet comes back.
class ConnectionMonitor extends StateNotifier<bool> {
  ConnectionMonitor({
    Stream<List<ConnectivityResult>>? changes,
    Future<List<ConnectivityResult>> Function()? current,
    Future<bool> Function()? reachable,
    this.retryEvery = const Duration(seconds: 5),
  })  : _reachable = reachable ?? _canReachApi,
        super(true) {
    final phone = (changes == null || current == null) ? Connectivity() : null;
    _changes = (changes ?? phone!.onConnectivityChanged)
        .listen(_onNetwork, onError: (_) {});
    // The first reading is ignored if the phone reports a change before it lands.
    final first = _generation;
    (current ?? phone!.checkConnectivity)().then((results) {
      if (mounted && _generation == first) _onNetwork(results);
    }).catchError((_) {});
    _lifecycle = AppLifecycleListener(onResume: recheck);
    _active = this;
  }

  final Duration retryEvery;
  final Future<bool> Function() _reachable;
  late final StreamSubscription<List<ConnectivityResult>> _changes;
  late final AppLifecycleListener _lifecycle;
  Timer? _retry;
  int _generation = 0;

  static ConnectionMonitor? _active;

  /// A request could not connect: test again now.
  static void connectionFailed() => _active?.recheck();

  /// A request reached the server, so the internet works.
  static void requestSucceeded() {
    final monitor = _active;
    if (monitor != null && !monitor.state) {
      monitor._generation++;
      monitor._set(true);
    }
  }

  void _onNetwork(List<ConnectivityResult> results) {
    if (results.every((r) => r == ConnectivityResult.none)) {
      _generation++; // any test still running is out of date
      _set(false);
    } else {
      recheck();
    }
  }

  Future<void> recheck() async {
    final generation = ++_generation;
    final ok = await _reachable();
    if (mounted && generation == _generation) _set(ok);
  }

  void _set(bool online) {
    if (online) {
      _retry?.cancel();
      _retry = null;
    } else {
      _retry ??= Timer.periodic(retryEvery, (_) => recheck());
    }
    if (state != online) state = online;
  }

  static Future<bool> _canReachApi() {
    final api = Uri.parse(AppConstants.baseUrl);
    return canReachHost(api.host, api.port, const Duration(seconds: 5));
  }

  @override
  void dispose() {
    _changes.cancel();
    _lifecycle.dispose();
    _retry?.cancel();
    if (identical(_active, this)) _active = null;
    super.dispose();
  }
}

final connectionStatusProvider =
    StateNotifierProvider<ConnectionMonitor, bool>((ref) => ConnectionMonitor());
