import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/constants/app_colors.dart';
import '../../core/network/connection_status.dart';
import '../../l10n/app_localizations.dart';

/// Sits above every screen. Shows "No internet connection" the moment the
/// phone goes offline, and "Back online" for a few seconds when it returns.
/// The screen below is pushed down, never covered, and keeps its state.
class ConnectionBanner extends ConsumerStatefulWidget {
  const ConnectionBanner({super.key, required this.child});

  final Widget child;

  static const backOnlineFor = Duration(seconds: 3);

  @override
  ConsumerState<ConnectionBanner> createState() => _ConnectionBannerState();
}

class _ConnectionBannerState extends ConsumerState<ConnectionBanner> {
  bool _backOnline = false;
  Timer? _hide;

  @override
  void dispose() {
    _hide?.cancel();
    super.dispose();
  }

  void _onChange(bool? was, bool online) {
    _hide?.cancel();
    if (!online) {
      setState(() => _backOnline = false);
    } else if (was == false) {
      setState(() => _backOnline = true);
      _hide = Timer(ConnectionBanner.backOnlineFor, () {
        if (mounted) setState(() => _backOnline = false);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<bool>(connectionStatusProvider, _onChange);
    final online = ref.watch(connectionStatusProvider);
    final show = !online || _backOnline;
    final media = MediaQuery.of(context);

    // The tree keeps the same shape whether or not the bar shows, so the
    // screens below are never rebuilt from scratch.
    return Column(
      children: [
        AnimatedSize(
          duration: const Duration(milliseconds: 200),
          child: show
              ? _Bar(online: online, topInset: media.padding.top)
              : const SizedBox(width: double.infinity),
        ),
        Expanded(
          child: MediaQuery(
            data: show ? media.removePadding(removeTop: true) : media,
            child: widget.child,
          ),
        ),
      ],
    );
  }
}

class _Bar extends StatelessWidget {
  const _Bar({required this.online, required this.topInset});

  final bool online;
  final double topInset;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final title = online ? l10n.backOnline : l10n.offlineTitle;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Material(
        key: Key(online ? 'connection_back_online' : 'connection_offline'),
        color: online ? AppColors.primary : const Color(0xFF3A3A3A),
        child: Semantics(
          liveRegion: true,
          child: Padding(
            padding: EdgeInsets.fromLTRB(16, topInset + 8, 16, 8),
            child: Row(
              children: [
                Icon(
                  online ? Icons.wifi_rounded : Icons.wifi_off_rounded,
                  color: Colors.white,
                  size: 22,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        title,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      if (!online)
                        Text(
                          l10n.offlineHint,
                          style: const TextStyle(color: Colors.white, fontSize: 13),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
