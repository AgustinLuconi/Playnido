import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../api.dart';
import '../downloads.dart';
import '../models.dart';
import 'cover.dart';
import 'edit_sheet.dart';
import 'explore.dart';
import 'theme.dart';

void say(BuildContext context, String message) => ScaffoldMessenger.of(context)
  ..hideCurrentSnackBar()
  ..showSnackBar(SnackBar(content: Text(message)));

/// Hace algo que necesita el servidor y, si no se puede, dice por qué.
Future<bool> attempt(BuildContext context, Future<void> Function() action) async {
  try {
    await action();
    return true;
  } on ApiException catch (error) {
    if (context.mounted) say(context, error.message);
    return false;
  }
}

String formatTime(Duration time) {
  final minutes = time.inMinutes % 60;
  final seconds = (time.inSeconds % 60).toString().padLeft(2, '0');
  return time.inHours > 0
      ? '${time.inHours}:${minutes.toString().padLeft(2, '0')}:$seconds'
      : '$minutes:$seconds';
}

String formatSize(int bytes) {
  final mb = bytes / 1024 / 1024;
  return mb >= 1024
      ? '${(mb / 1024).toStringAsFixed(1).replaceAll('.', ',')} GB'
      : '${mb.round()} MB';
}

/// El menú de un tema: qué se puede hacer con él.
Future<void> showItemMenu(
  BuildContext context,
  Account account,
  Media item, {
  Playlist? playlist,
}) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  showDragHandle: true,
  builder: (sheet) {
    // `context` sigue vivo cuando el menú se cierra; `sheet`, no.
    Widget option(IconData icon, String label, FutureOr<void> Function() action) => ListTile(
      leading: Icon(icon),
      title: Text(label),
      onTap: () {
        Navigator.pop(sheet);
        unawaited(attempt(context, () async => action()));
      },
    );
    final download = account.downloads.state(item.id);
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: SizedBox.square(
                dimension: 48,
                child: Cover(item: item, covers: account.covers),
              ),
              title: Text(item.title, maxLines: 2, overflow: TextOverflow.ellipsis),
              subtitle: item.artist == null ? null : Text(item.artist!),
            ),
            option(Icons.playlist_play, 'Que suene después', () async {
              await account.player.enqueue(item, next: true);
            }),
            option(Icons.queue_music, 'Agregar al final de la cola', () async {
              await account.player.enqueue(item, next: false);
            }),
            option(
              item.favorite ? Icons.favorite : Icons.favorite_border,
              item.favorite ? 'Sacar de favoritos' : 'Agregar a favoritos',
              () => account.library.setFavorite(item, !item.favorite),
            ),
            option(
              Icons.playlist_add,
              'Agregar a una lista',
              () => showAddToPlaylist(context, account, item),
            ),
            if (playlist != null)
              option(
                Icons.playlist_remove,
                'Sacar de esta lista',
                () => account.library.removeFromPlaylist(playlist, item),
              ),
            switch (download) {
              null => option(Icons.download, 'Descargar', () => _download(context, account, item)),
              DownloadState.downloading => option(
                Icons.close,
                'Cancelar la descarga',
                () => account.downloads.remove(item.id),
              ),
              DownloadState.ready => option(
                Icons.delete_outline,
                'Borrar la descarga',
                () => account.downloads.remove(item.id),
              ),
              DownloadState.failed => option(
                Icons.refresh,
                'Reintentar la descarga',
                () => account.downloads.add(item),
              ),
            },
            if (item.mine)
              option(
                Icons.edit_outlined,
                'Editar datos e imagen',
                () => showEdit(context, account, item),
              ),
            if (item.channel case final channel? when !item.mine)
              option(
                Icons.account_circle_outlined,
                'Ver el canal de ${channel.name}',
                () => openChannel(context, account, channel),
              ),
            if (!item.mine) ...[
              option(
                Icons.info_outline,
                'Detalles y licencia',
                () => showDetails(context, account, item),
              ),
              option(Icons.flag_outlined, 'Denunciar', () => showReport(context, account, item)),
            ],
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  },
);

Future<void> _download(BuildContext context, Account account, Media item) async {
  if (!item.mine && !item.favorite) {
    // Lo ajeno que no está guardado en ningún lado se limpiaría del teléfono.
    await account.library.setFavorite(item, true);
    if (context.mounted) say(context, 'Lo descargamos y quedó en tus favoritos.');
  }
  await account.downloads.add(item);
}

Future<void> showAddToPlaylist(
  BuildContext context,
  Account account,
  Media item,
) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  showDragHandle: true,
  builder: (sheet) => ListView(
    shrinkWrap: true,
    children: [
      ListTile(
        leading: const Icon(Icons.add),
        title: const Text('Lista nueva'),
        onTap: () async {
          Navigator.pop(sheet);
          final name = await askName(context, title: 'Lista nueva', action: 'Crear');
          if (name == null || !context.mounted) return;
          final done = await attempt(context, () async {
            await account.library.addToPlaylist(await account.library.createPlaylist(name), item);
          });
          if (done && context.mounted) say(context, 'Agregado a $name');
        },
      ),
      for (final list in account.library.playlists)
        ListTile(
          leading: const Icon(Icons.queue_music),
          title: Text(list.name),
          trailing: list.itemIds.contains(item.id)
              ? const Icon(Icons.check, semanticLabel: 'Ya está')
              : null,
          onTap: () async {
            Navigator.pop(sheet);
            if (list.itemIds.contains(item.id)) return;
            final done = await attempt(context, () => account.library.addToPlaylist(list, item));
            if (done && context.mounted) say(context, 'Agregado a ${list.name}');
          },
        ),
    ],
  ),
);

Future<String?> askName(
  BuildContext context, {
  required String title,
  required String action,
  String initial = '',
}) => showDialog<String>(
  context: context,
  builder: (context) => _NameDialog(title: title, action: action, initial: initial),
);

class _NameDialog extends StatefulWidget {
  const _NameDialog({required this.title, required this.action, required this.initial});

  final String title;
  final String action;
  final String initial;

  @override
  State<_NameDialog> createState() => _NameDialogState();
}

class _NameDialogState extends State<_NameDialog> {
  late final _name = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  void _done() {
    final name = _name.text.trim();
    if (name.isNotEmpty) Navigator.pop(context, name);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _name,
      autofocus: true,
      maxLength: 100,
      textCapitalization: TextCapitalization.sentences,
      onSubmitted: (_) => _done(),
      decoration: const InputDecoration(labelText: 'Nombre'),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancelar')),
      FilledButton(onPressed: _done, child: Text(widget.action)),
    ],
  );
}

Future<bool> confirm(
  BuildContext context, {
  required String title,
  required String text,
  required String action,
}) async =>
    await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: Text(text),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancelar')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: context.palette.alert),
            onPressed: () => Navigator.pop(context, true),
            child: Text(action),
          ),
        ],
      ),
    ) ??
    false;
