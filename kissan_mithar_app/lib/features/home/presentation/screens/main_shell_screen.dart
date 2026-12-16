import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../notifications/providers/notifications_provider.dart';
import '../../../profile/providers/profile_provider.dart';

class MainShellScreen extends ConsumerWidget {
  final StatefulNavigationShell? navigationShell;
  final Widget child;

  const MainShellScreen({
    super.key,
    this.navigationShell,
    required this.child,
  });

  int _calculateSelectedIndex(BuildContext context) {
    final String location = GoRouterState.of(context).uri.path;
    if (location.startsWith('/home')) return 0;
    if (location.startsWith('/activity')) return 1;
    if (location.startsWith('/videos')) return 2;
    if (location.startsWith('/profile')) return 3;
    return 0;
  }

  void _onItemTapped(int index, BuildContext context) {
    switch (index) {
      case 0: context.go('/home'); break;
      case 1: context.go('/activity'); break;
      case 2: context.go('/videos'); break;
      case 3: context.go('/profile'); break;
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context)!;
    final selectedIndex = _calculateSelectedIndex(context);
    final unreadCount = ref.watch(notificationsProvider).unreadCount;
    final profilePhotoUrl = ref.watch(profileProvider.select((s) => s.photoUrl));
    // KM 360's chat gets the whole height (it has its own Back button).
    final fullScreen = GoRouterState.of(context).uri.path.startsWith('/ai-assistant');

    return PopScope(
      canPop: selectedIndex == 0,
      onPopInvoked: (didPop) {
        if (didPop) return;
        if (selectedIndex != 0) {
          context.go('/home');
        }
      },
      child: Scaffold(
        backgroundColor: AppColors.background,
        body: child,
        bottomNavigationBar: fullScreen ? null : Container(
          decoration: BoxDecoration(
            color: Colors.white,
            boxShadow: [
              BoxShadow(
                color: Colors.black.withAlpha(12),
                blurRadius: 16,
                offset: const Offset(0, -4),
              ),
            ],
          ),
          child: SafeArea(
            top: false,
            child: Container(
              height: 68,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceAround,
                children: [
                  _buildNavItem(
                    context: context,
                    index: 0,
                    isSelected: selectedIndex == 0,
                    icon: Icons.home_rounded,
                    activeIcon: Icons.home_rounded,
                    label: l10n.home, // Replace with l10n.home if available, keeping it safe
                    onTap: () => _onItemTapped(0, context),
                  ),
                  _buildNavItem(
                    context: context,
                    index: 1,
                    isSelected: selectedIndex == 1,
                    icon: Icons.grass_rounded,
                    activeIcon: Icons.grass_rounded,
                    label: "My Farm",
                    onTap: () => _onItemTapped(1, context),
                  ),
                  _buildNavItem(
                    context: context,
                    index: 2,
                    isSelected: selectedIndex == 2,
                    icon: Icons.play_circle_outline_rounded,
                    activeIcon: Icons.play_circle_filled_rounded,
                    label: "Videos",
                    onTap: () => _onItemTapped(2, context),
                  ),
                  _buildNavItem(
                    context: context,
                    index: 3,
                    isSelected: selectedIndex == 3,
                    icon: Icons.person_outline_rounded,
                    activeIcon: Icons.person_rounded,
                    customIcon: _buildProfileAvatarIcon(profilePhotoUrl, selectedIndex == 3),
                    label: l10n.profile,
                    onTap: () => _onItemTapped(3, context),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildProfileAvatarIcon(String? photoUrl, bool isSelected) {
    final defaultAsset = Image.asset(
      'assets/images/profile-image.png',
      fit: BoxFit.cover,
      errorBuilder: (context, error, stackTrace) => const Icon(
        Icons.person_rounded,
        size: 16,
        color: Color(0xFF1B6327),
      ),
    );

    Widget avatarImage = defaultAsset;
    if (photoUrl != null && photoUrl.isNotEmpty) {
      if (photoUrl.startsWith('http')) {
        avatarImage = Image.network(
          photoUrl,
          fit: BoxFit.cover,
          errorBuilder: (context, error, stackTrace) => defaultAsset,
        );
      } else if (!kIsWeb) {
        final file = File(photoUrl);
        if (file.existsSync()) {
          avatarImage = Image.file(
            file,
            fit: BoxFit.cover,
            errorBuilder: (context, error, stackTrace) => defaultAsset,
          );
        }
      }
    }

    return Container(
      width: 26,
      height: 26,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: const Color(0xFFE8F5E9),
        border: Border.all(
          color: isSelected ? const Color(0xFF1B6327) : const Color(0xFFCBD5E1),
          width: isSelected ? 2 : 1.5,
        ),
      ),
      child: ClipOval(
        child: SizedBox(
          width: 24,
          height: 24,
          child: avatarImage,
        ),
      ),
    );
  }

  Widget _buildNavItem({
    required BuildContext context,
    required int index,
    required bool isSelected,
    required IconData icon,
    required IconData activeIcon,
    Widget? customIcon,
    required String label,
    required VoidCallback onTap,
    int badgeCount = 0,
  }) {
    final primaryColor = const Color(0xFF1B6327);
    final inactiveColor = AppColors.textSecondary;

    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 2), // Reduced to fix 2px overflow
          child: Column(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 200),
                    padding: EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: customIcon != null ? 3 : 4,
                    ),
                    decoration: BoxDecoration(
                      color: isSelected ? const Color(0xFFE8F5E9) : Colors.transparent,
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: customIcon ??
                        Icon(
                          isSelected ? activeIcon : icon,
                          color: isSelected ? primaryColor : inactiveColor,
                          size: 24,
                        ),
                  ),
                  if (badgeCount > 0)
                    Positioned(
                      top: -2,
                      right: 10,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                        decoration: BoxDecoration(
                          color: const Color(0xFFD32F2F),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: Colors.white, width: 1.5),
                        ),
                        constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
                        child: Text(
                          badgeCount > 9 ? '9+' : '$badgeCount',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 2),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                  color: isSelected ? primaryColor : inactiveColor,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
