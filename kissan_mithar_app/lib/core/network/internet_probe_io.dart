import 'dart:io';

/// Opens and closes one connection to [host]. A phone can be on Wi-Fi or
/// mobile data with no internet behind it; this tells the two apart.
Future<bool> canReachHost(String host, int port, Duration timeout) async {
  try {
    final addresses = await InternetAddress.lookup(host).timeout(timeout);
    if (addresses.isEmpty) return false;
    final socket = await Socket.connect(addresses.first, port, timeout: timeout);
    socket.destroy();
    return true;
  } catch (_) {
    return false;
  }
}
