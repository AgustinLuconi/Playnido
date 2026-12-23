import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../models.dart';
import 'actions.dart';
import 'media_list.dart';
import 'player_bar.dart';
import 'theme.dart';

typedef _Pick = List<Media> Function();

class ListsSliver extends StatelessWidget {
  const ListsSliver({super.key, required this.account});

  final Account account;

  void _open(BuildContext context, Widget page) =>
      unawaited(Navigator.push(context, MaterialPageRoute<void>(builder: (_) => page)));

  @override
  Widget build(BuildContext context) {
    final library = account.library;
    Widget fixed(IconData icon, String title, _Pick pick, String empty, Listenable listenable) =>
        ListTile(
          leading: Icon(icon, color: context.palette.teal),
          title: Text(title, style: const TextStyle(fontSize: 18)),
          onTap: () => _open(
            context,
            _FixedListPage(
              account: account,
              title: title,
              pick: pick,
              empty: empty,
              listenable: listenable,
            ),
          ),
        );
    return SliverList.list(
      children: [
        fixed(
          Icons.download_done,
          'Descargas',
          () => library.pick(account.downloads.ids),
          'Descargá algo desde sus opciones y lo tenés también sin internet.',
          Listenable.merge([library, account.downloads]),
        ),
        fixed(
          Icons.favorite,
          'Favoritos',
          () => library.favorites,
          'Todavía no marcaste favoritos.',
          library,
        ),
        fixed(
          Icons.history,
          'Historial',
          () => library.history,
          'Acá aparece lo que vas escuchando.',
          library,
        ),
        const Divider(height: 24, indent: 16, endIndent: 16),
        ListTile(
          leading: const Icon(Icons.add),
          title: const Text('Lista nueva', style: TextStyle(fontSize: 18)),
          onTap: () async {
            final name = await askName(context, title: 'Lista nueva', action: 'Crear');
            if (name == null || !context.mounted) return;
            await attempt(context, () => library.createPlaylist(name));
          },
        ),
        for (final list in library.playlists)
          ListTile(
            leading: const Icon(Icons.queue_music),
            title: Text(list.name, style: const TextStyle(fontSize: 18)),
            subtitle: Text(
              list.itemIds.length == 1 ? '1 tema' : '${list.itemIds.length} temas',
              style: TextStyle(color: context.palette.soft),
            ),
            onTap: () => _open(context, PlaylistPage(account: account, id: list.id)),
          ),
      ],
    );
  }
}

class _FixedListPage extends StatelessWidget {
  const _FixedListPage({
    required this.account,
    required this.title,
    required this.pick,
    required this.empty,
    required this.listenable,
  });

  final Account account;
  final String title;
  final _Pick pick;
  final String empty;
  final Listenable listenable;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: _Title(title)),
    bottomNavigationBar: PlayerBar(account: account),
    body: ListenableBuilder(
      listenable: listenable,
      builder: (context, _) {
        final items = pick();
        if (items.isEmpty) return _Empty(empty);
        return CustomScrollView(
          slivers: [
            SliverToBoxAdapter(
              child: PlayButtons(account: account, items: items),
            ),
            if (title == 'Descargas')
              SliverToBoxAdapter(
                child: _UsedSpace(
                  // Se vuelve a medir solo cuando termina o se borra alguna.
                  key: ValueKey(items.where((item) => account.downloads.isReady(item.id)).length),
                  account: account,
                ),
              ),
            MediaSliver(account: account, items: items),
          ],
        );
      },
    ),
  );
}

class _UsedSpace extends StatefulWidget {
  const _UsedSpace({super.key, required this.account});

  final Account account;

  @override
  State<_UsedSpace> createState() => _UsedSpaceState();
}

class _UsedSpaceState extends State<_UsedSpace> {
  late final Future<int> _size = widget.account.downloads.usedBytes();

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _size,
    builder: (context, size) => Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Text(
        size.hasData ? 'Ocupan ${formatSize(size.data!)} en este teléfono' : '',
        style: TextStyle(fontSize: 15, color: context.palette.soft),
      ),
    ),
  );
}

class PlaylistPage extends StatefulWidget {
  const PlaylistPage({super.key, required this.account, required this.id});

  final Account account;
  final String id;

  @override
  State<PlaylistPage> createState() => _PlaylistPageState();
}

class _PlaylistPageState extends State<PlaylistPage> {
  bool _sorting = false;

  Account get account => widget.account;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: account.library,
    builder: (context, _) {
      final library = account.library;
      final list = library.playlists.where((list) => list.id == widget.id).firstOrNull;
      if (list == null) {
        return Scaffold(appBar: AppBar(), body: const _Empty('Esta lista ya no está.'));
      }
      final items = library.pick(list.itemIds);
      return Scaffold(
        bottomNavigationBar: PlayerBar(account: account),
        appBar: AppBar(
          title: _Title(list.name),
          actions: _sorting
              ? [
                  TextButton(
                    onPressed: () => setState(() => _sorting = false),
                    child: const Text('Listo'),
                  ),
                ]
              : [_menu(context, list, items)],
        ),
        body: items.isEmpty
            ? const _Empty('Agregale temas desde sus opciones, en Música o en Videos.')
            : _sorting
            ? _sortable(context, list, items)
            : CustomScrollView(
                slivers: [
                  SliverToBoxAdapter(
                    child: PlayButtons(account: account, items: items),
                  ),
                  MediaSliver(account: account, items: items, playlist: list),
                ],
              ),
      );
    },
  );

  Widget _menu(BuildContext context, Playlist list, List<Media> items) =>
      PopupMenuButton<Future<void> Function()>(
        tooltip: 'Opciones de la lista',
        onSelected: (action) => unawaited(action()),
        itemBuilder: (_) => [
          if (items.isNotEmpty)
            PopupMenuItem(
              value: () => attempt(context, () async {
                for (final item in items) {
                  if (item.isReady && account.downloads.state(item.id) == null) {
                    await account.downloads.add(item);
                  }
                }
              }),
              child: const Text('Descargar todo'),
            ),
          if (items.length > 1)
            PopupMenuItem(
              value: () async => setState(() => _sorting = true),
              child: const Text('Cambiar el orden'),
            ),
          PopupMenuItem(
            value: () async {
              final name = await askName(
                context,
                title: 'Cambiar el nombre',
                action: 'Guardar',
                initial: list.name,
              );
              if (name == null || !context.mounted) return;
              await attempt(context, () => account.library.renamePlaylist(list, name));
            },
            child: const Text('Cambiar el nombre'),
          ),
          PopupMenuItem(
            value: () async {
              final sure = await confirm(
                context,
                title: '¿Borrar ${list.name}?',
                text: 'Los temas siguen en tu biblioteca.',
                action: 'Borrar',
              );
              if (!sure || !context.mounted) return;
              final navigator = Navigator.of(context);
              if (await attempt(context, () => account.library.removePlaylist(list))) {
                navigator.pop();
              }
            },
            child: const Text('Borrar la lista'),
          ),
        ],
      );

  Widget _sortable(BuildContext context, Playlist list, List<Media> items) =>
      ReorderableListView.builder(
        itemCount: items.length,
        onReorderItem: (from, to) {
          final ids = [for (final item in items) item.id];
          ids.insert(to, ids.removeAt(from));
          unawaited(attempt(context, () => account.library.reorderPlaylist(list, ids)));
        },
        itemBuilder: (context, index) => ListTile(
          key: ValueKey(items[index].id),
          title: Text(items[index].title, maxLines: 1, overflow: TextOverflow.ellipsis),
          trailing: ReorderableDragStartListener(
            index: index,
            child: const Icon(Icons.drag_handle, semanticLabel: 'Mover'),
          ),
        ),
      );
}

class _Title extends StatelessWidget {
  const _Title(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    maxLines: 1,
    overflow: TextOverflow.ellipsis,
    style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700),
  );
}

class _Empty extends StatelessWidget {
  const _Empty(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(16),
    child: Text(text, style: TextStyle(fontSize: 19, color: context.palette.soft)),
  );
}
