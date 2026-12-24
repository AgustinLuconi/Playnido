import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../downloads.dart';
import '../models.dart';
import 'actions.dart';
import 'cover.dart';
import 'player_page.dart';
import 'theme.dart';

/// Los temas y videos de una sección, para poner dentro de un `CustomScrollView`.
class MediaSliver extends StatelessWidget {
  const MediaSliver({super.key, required this.account, required this.items, this.playlist});

  final Account account;
  final List<Media> items;
  final Playlist? playlist;

  @override
  Widget build(BuildContext context) => SliverList.builder(
    itemCount: items.length,
    itemBuilder: (context, index) => MediaTile(
      account: account,
      item: items[index],
      playlist: playlist,
      onPlay: () => playFrom(context, account, items, item: items[index]),
    ),
  );
}

/// Reproduce y, si es un video, abre la pantalla para verlo.
void playFrom(
  BuildContext context,
  Account account,
  List<Media> items, {
  Media? item,
  bool shuffled = false,
}) {
  unawaited(account.player.playAll(items, item: item, shuffled: shuffled));
  if ((item?.isVideo ?? false) && !account.player.audioOnly) openPlayer(context, account);
}

class MediaTile extends StatelessWidget {
  const MediaTile({
    super.key,
    required this.account,
    required this.item,
    required this.onPlay,
    this.playlist,
  });

  final Account account;
  final Media item;
  final Playlist? playlist;
  final VoidCallback onPlay;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([account.player, account.downloads]),
    builder: (context, _) {
      final palette = context.palette;
      final current = account.player.current?.id == item.id;
      final download = account.downloads.state(item.id);
      final reachable = !account.library.offline || download == DownloadState.ready;
      final subtitle = switch (item.status) {
        'processing' when item.isWaiting => 'En espera para convertirse',
        'processing' => 'Convirtiendo, ${item.progress}%',
        'failed' => 'No se pudo convertir',
        'uploading' => 'Subiendo',
        _ => [
          item.mine ? item.artist : item.channel?.name ?? item.artist,
          if (item.seconds > 0) formatTime(item.duration),
        ].nonNulls.join('  '),
      };
      return Opacity(
        opacity: item.isReady && reachable ? 1 : 0.5,
        child: InkWell(
          onTap: item.isReady ? onPlay : null,
          onLongPress: item.isReady ? () => _menu(context) : null,
          child: Padding(
            padding: const EdgeInsets.only(left: 16, top: 8, bottom: 8),
            child: Row(
              children: [
                SizedBox(
                  width: item.isVideo ? 112 : 52,
                  height: item.isVideo ? 63 : 52,
                  child: Cover(item: item, covers: account.covers),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.title,
                        maxLines: item.isVideo ? 2 : 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w500,
                          color: current ? palette.teal : null,
                        ),
                      ),
                      Row(
                        children: [
                          if (download != null) ...[
                            _DownloadMark(
                              state: download,
                              progress: account.downloads.progress(item.id),
                            ),
                            const SizedBox(width: 6),
                          ],
                          Expanded(
                            child: Text(
                              subtitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 15, color: palette.soft),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Más opciones para ${item.title}',
                  icon: const Icon(Icons.more_vert),
                  onPressed: item.isReady ? () => _menu(context) : null,
                ),
              ],
            ),
          ),
        ),
      );
    },
  );

  void _menu(BuildContext context) =>
      unawaited(showItemMenu(context, account, item, playlist: playlist));
}

class _DownloadMark extends StatelessWidget {
  const _DownloadMark({required this.state, required this.progress});

  final DownloadState state;
  final double progress;

  @override
  Widget build(BuildContext context) => switch (state) {
    DownloadState.ready => Icon(
      Icons.download_done,
      size: 17,
      color: context.palette.teal,
      semanticLabel: 'Descargado',
    ),
    DownloadState.failed => Icon(
      Icons.error_outline,
      size: 17,
      color: context.palette.alert,
      semanticLabel: 'La descarga falló',
    ),
    DownloadState.downloading => SizedBox.square(
      dimension: 14,
      child: CircularProgressIndicator(
        value: progress > 0 ? progress : null,
        strokeWidth: 2.5,
        semanticsLabel: 'Descargando',
      ),
    ),
  };
}

class PlayButtons extends StatelessWidget {
  const PlayButtons({super.key, required this.account, required this.items});

  final Account account;
  final List<Media> items;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
    child: Wrap(
      spacing: 12,
      runSpacing: 8,
      children: [
        FilledButton.icon(
          onPressed: () => playFrom(context, account, items, item: items.firstOrNull),
          icon: const Icon(Icons.play_arrow),
          label: const Text('Reproducir'),
        ),
        TextButton.icon(
          style: TextButton.styleFrom(minimumSize: const Size(0, 48)),
          onPressed: () => playFrom(context, account, items, shuffled: true),
          icon: const Icon(Icons.shuffle),
          label: const Text('Mezclar'),
        ),
      ],
    ),
  );
}
