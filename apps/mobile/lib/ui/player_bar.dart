import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../player/pip.dart';
import 'cover.dart';
import 'player_page.dart';
import 'theme.dart';

/// Deja a mano la ventana flotante para las pantallas de adentro.
class FloatingScope extends InheritedWidget {
  const FloatingScope({super.key, required this.floating, required super.child});

  final FloatingVideo floating;

  @override
  bool updateShouldNotify(FloatingScope old) => old.floating != floating;
}

/// Lo que suena, abajo de todas las pantallas.
class PlayerBar extends StatelessWidget {
  const PlayerBar({super.key, required this.account, this.atBottom = true});

  final Account account;

  /// Si no hay nada más abajo, deja lugar para los gestos de Android.
  final bool atBottom;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: account.player,
    builder: (context, _) {
      final player = account.player;
      final item = player.current;
      if (item == null) return const SizedBox.shrink();
      final palette = context.palette;
      return Material(
        color: palette.lift,
        child: SafeArea(
          top: false,
          bottom: atBottom,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ValueListenableBuilder(
                valueListenable: player.position,
                builder: (context, position, _) => LinearProgressIndicator(
                  minHeight: 3,
                  value: player.duration > Duration.zero
                      ? (position.inMilliseconds / player.duration.inMilliseconds).clamp(0, 1)
                      : 0,
                ),
              ),
              InkWell(
                onTap: () => openPlayer(context, account),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
                  child: Row(
                    children: [
                      SizedBox(
                        width: player.showsVideo ? 85 : 48,
                        height: 48,
                        child: Cover(item: item, covers: account.covers),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                            ),
                            if (player.error ?? item.artist case final String text)
                              Text(
                                text,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 14,
                                  color: player.error == null ? palette.soft : palette.alert,
                                ),
                              ),
                          ],
                        ),
                      ),
                      IconButton.filled(
                        tooltip: player.wanted ? 'Pausar' : 'Reproducir',
                        iconSize: 28,
                        icon: Icon(player.wanted ? Icons.pause : Icons.play_arrow),
                        onPressed: player.toggle,
                      ),
                      IconButton(
                        tooltip: 'Siguiente',
                        icon: const Icon(Icons.skip_next),
                        onPressed: player.hasNext ? player.next : null,
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    },
  );
}
