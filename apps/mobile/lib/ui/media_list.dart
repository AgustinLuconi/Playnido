import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../downloads.dart';
import '../models.dart';
import 'actions.dart';
import 'cover.dart';
import 'player_page.dart';
import 'scene.dart';
import 'theme.dart';

/// Los temas y videos de una sección, para poner dentro de un `CustomScrollView`.
class MediaSliver extends StatelessWidget {
  const MediaSliver({
    super.key,
    required this.account,
    required this.items,
    this.playlist,
    this.large = false,
  });

  final Account account;
  final List<Media> items;
  final Playlist? playlist;
  final bool large;

  @override
  Widget build(BuildContext context) => SliverList.builder(
    itemCount: items.length,
    itemBuilder: (context, index) => MediaTile(
      account: account,
      item: items[index],
      playlist: playlist,
      large: large,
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
    this.large = false,
  });

  final Account account;
  final Media item;
  final Playlist? playlist;
  final VoidCallback onPlay;

  /// Con la tapa a todo el ancho, para los videos.
  final bool large;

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
          if (item.seconds > 0 && !large) formatTime(item.duration),
        ].nonNulls.join('  '),
      };
      final text = Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            item.title,
            maxLines: item.isVideo ? 2 : 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 17,
              height: 1.2,
              fontWeight: FontWeight.w600,
              color: current ? palette.teal : null,
              decoration: current ? TextDecoration.underline : null,
              decorationColor: palette.yolk,
              decorationThickness: 2,
            ),
          ),
          const SizedBox(height: 2),
          Row(
            children: [
              if (download != null) ...[
                _DownloadMark(state: download, progress: account.downloads.progress(item.id)),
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
      );
      final more = IconButton(
        tooltip: 'Más opciones para ${item.title}',
        icon: const Icon(Icons.more_vert),
        onPressed: item.isReady ? () => _menu(context) : null,
      );
      return Opacity(
        opacity: item.isReady && reachable ? 1 : 0.5,
        child: Padding(
          padding: EdgeInsets.fromLTRB(8, large ? 6 : 0, 8, large ? 10 : 0),
          child: Material(
            color: current && !large ? palette.lift : Colors.transparent,
            borderRadius: BorderRadius.circular(16),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: item.isReady ? onPlay : null,
              onLongPress: item.isReady ? () => _menu(context) : null,
              child: large
                  ? Padding(
                      padding: const EdgeInsets.only(left: 8, top: 8),
                      child: Column(
                        children: [
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: _WideCover(account: account, item: item, current: current),
                          ),
                          const SizedBox(height: 4),
                          Row(
                            children: [
                              Expanded(child: text),
                              more,
                            ],
                          ),
                        ],
                      ),
                    )
                  : Padding(
                      padding: const EdgeInsets.only(left: 8, top: 7, bottom: 7),
                      child: Row(
                        children: [
                          SizedBox(
                            width: item.isVideo ? 100 : 52,
                            height: item.isVideo ? 56 : 52,
                            child: Stack(
                              fit: StackFit.expand,
                              children: [
                                Cover(item: item, covers: account.covers),
                                if (current)
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(8),
                                    child: PlayingBars(
                                      id: item.id,
                                      moving: account.player.playing,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(child: text),
                          more,
                        ],
                      ),
                    ),
            ),
          ),
        ),
      );
    },
  );

  void _menu(BuildContext context) =>
      unawaited(showItemMenu(context, account, item, playlist: playlist));
}

/// La tapa de un video, con lo que dura y hasta dónde se vio.
class _WideCover extends StatelessWidget {
  const _WideCover({required this.account, required this.item, required this.current});

  final Account account;
  final Media item;
  final bool current;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(14),
    child: AspectRatio(
      aspectRatio: 16 / 9,
      child: Stack(
        fit: StackFit.expand,
        children: [
          Cover(item: item, covers: account.covers, radius: 0),
          if (current) PlayingBars(id: item.id, moving: account.player.playing),
          if (item.seconds > 0)
            Positioned(
              right: 8,
              bottom: 10,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: const Color(0xcc000000),
                  borderRadius: BorderRadius.circular(5),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                  child: Text(
                    formatTime(item.duration),
                    style: const TextStyle(fontSize: 14, color: Colors.white),
                  ),
                ),
              ),
            ),
          if (item.seconds > 0 && item.position > 0)
            Align(
              alignment: Alignment.bottomCenter,
              child: LinearProgressIndicator(
                minHeight: 4,
                value: (item.position / item.seconds).clamp(0, 1),
                semanticsLabel: 'Lo que ya viste',
              ),
            ),
        ],
      ),
    ),
  );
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

/// Cuánta música hay y cómo escucharla toda, en una sola línea.
class PlayAllRow extends StatelessWidget {
  const PlayAllRow({super.key, required this.account, required this.items});

  final Account account;
  final List<Media> items;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 16, right: 4),
    child: Row(
      children: [
        Text(countLabel(items.length), style: TextStyle(fontSize: 16, color: context.palette.soft)),
        Expanded(
          child: Wrap(
            alignment: WrapAlignment.end,
            children: [
              TextButton.icon(
                style: TextButton.styleFrom(minimumSize: const Size(0, 48)),
                onPressed: () => playFrom(context, account, items, shuffled: true),
                icon: const Icon(Icons.shuffle),
                label: const Text('Mezclar'),
              ),
              TextButton.icon(
                style: TextButton.styleFrom(minimumSize: const Size(0, 48)),
                onPressed: () => playFrom(context, account, items, item: items.firstOrNull),
                icon: const Icon(Icons.play_arrow),
                label: const Text('Reproducir'),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

String countLabel(int count) => count == 1 ? '1 tema' : '$count temas';
