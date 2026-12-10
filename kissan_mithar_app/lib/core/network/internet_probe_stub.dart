/// Web: the browser already tells us when it goes offline, so trust that.
Future<bool> canReachHost(String host, int port, Duration timeout) async => true;
