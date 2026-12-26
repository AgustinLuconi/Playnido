import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../models.dart';
import 'actions.dart';
import 'cover.dart';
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
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: account.downloads,
    builder: (context, _) {
      final library = account.library;
      final cards = [
        _fixed(
          context,
          art: const _IconArt(icon: Icons.download_done, tone: _Tone.teal),
          title: 'Descargas',
          pick: () => library.pick(account.downloads.ids),
          empty: 'Descargá algo desde sus opciones y lo tenés también sin internet.',
          listenable: Listenable.merge([library, account.downloads]),
        ),
        _fixed(
          context,
          art: const _IconArt(icon: Icons.favorite, tone: _Tone.yolk),
          title: 'Favoritos',
          pick: () => library.favorites,
          empty: 'Todavía no marcaste favoritos.',
          listenable: library,
        ),
        _fixed(
          context,
          art: const _IconArt(icon: Icons.history, tone: _Tone.ink),
          title: 'Historial',
          detail: 'Lo último que pusiste',
          pick: () => library.history,
          empty: 'Acá aparece lo que vas escuchando.',
          listenable: library,
        ),
        for (final list in library.playlists)
          _ListCard(
            art: _Collage(account: account, items: library.pick(list.itemIds)),
            title: list.name,
            detail: countLabel(list.itemIds.length),
            onTap: () => _open(context, PlaylistPage(account: account, id: list.id)),
          ),
      ];
      return SliverMainAxisGroup(
        slivers: [
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
              child: Align(
                alignment: Alignment.centerLeft,
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: context.palette.line,
                    foregroundColor: context.palette.ink,
                  ),
                  onPressed: () => _create(context),
                  icon: const Icon(Icons.add),
                  label: const Text('Crear lista'),
                ),
              ),
            ),
          ),
          SliverPadding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            sliver: SliverLayoutBuilder(
              builder: (context, box) {
                const gap = 16.0;
                final columns = (box.crossAxisExtent / 220).ceil().clamp(2, 6);
                final side = (box.crossAxisExtent - gap * (columns - 1)) / columns;
                // El texto puede ser más grande según lo que se haya elegido en Android.
                final text = MediaQuery.textScalerOf(context).scale(48);
                return SliverGrid.count(
                  crossAxisCount: columns,
                  crossAxisSpacing: gap,
                  mainAxisSpacing: 12,
                  childAspectRatio: side / (side + text + 10),
                  children: cards,
                );
              },
            ),
          ),
        ],
      );
    },
  );

  Future<void> _create(BuildContext context) async {
    final name = await askName(context, title: 'Lista nueva', action: 'Crear');
    if (name == null || !context.mounted) return;
    await attempt(context, () => account.library.createPlaylist(name));
  }

  Widget _fixed(
    BuildContext context, {
    required Widget art,
    required String title,
    required _Pick pick,
    required String empty,
    required Listenable listenable,
    String? detail,
  }) => _ListCard(
    art: art,
    title: title,
    detail: detail ?? countLabel(pick().length),
    onTap: () => _open(
      context,
      _FixedListPage(
        account: account,
        art: art,
        title: title,
        pick: pick,
        empty: empty,
        listenable: listenable,
      ),
    ),
  );
}

enum _Tone { teal, yolk, ink }

class _IconArt extends StatelessWidget {
  const _IconArt({required this.icon, required this.tone});

  final IconData icon;
  final _Tone tone;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final (back, front) = switch (tone) {
      _Tone.teal => (palette.teal, palette.onTeal),
      _Tone.yolk => (palette.yolk, const Color(0xff12302c)),
      _Tone.ink => (palette.ink, palette.shell),
    };
    return ColoredBox(
      color: back,
      child: FractionallySizedBox(
        widthFactor: 0.4,
        heightFactor: 0.4,
        child: FittedBox(child: Icon(icon, color: front)),
      ),
    );
  }
}

/// Las primeras cuatro tapas de una lista, juntas como en un nido.
class _Collage extends StatelessWidget {
  const _Collage({required this.account, required this.items});

  final Account account;
  final List<Media> items;

  @override
  Widget build(BuildContext context) {
    Widget cover(Media item) => Cover(item: item, covers: account.covers, radius: 0);
    if (items.isEmpty) {
      return ColoredBox(
        color: context.palette.line,
        child: Icon(Icons.playlist_add, size: 40, color: context.palette.soft),
      );
    }
    if (items.length < 4) return cover(items.first);
    Widget pair(int from) => Expanded(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(child: cover(items[from])),
          Expanded(child: cover(items[from + 1])),
        ],
      ),
    );
    return Column(children: [pair(0), pair(2)]);
  }
}

class _ListCard extends StatelessWidget {
  const _ListCard({
    required this.art,
    required this.title,
    required this.detail,
    required this.onTap,
  });

  final Widget art;
  final String title;
  final String detail;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
    borderRadius: BorderRadius.circular(18),
    onTap: onTap,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        AspectRatio(
          aspectRatio: 1,
          child: ClipRRect(borderRadius: BorderRadius.circular(18), child: art),
        ),
        const SizedBox(height: 6),
        Text(
          title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 17, height: 1.25, fontWeight: FontWeight.w600),
        ),
        Text(
          detail,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(fontSize: 15, height: 1.25, color: context.palette.soft),
        ),
      ],
    ),
  );
}

/// Lo de arriba de una lista abierta: sus tapas, su nombre y cuánto tiene.
class _ListHeader extends StatelessWidget {
  const _ListHeader({required this.art, required this.title, required this.count});

  final Widget art;
  final String title;
  final int count;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
    child: Row(
      children: [
        SizedBox.square(
          dimension: 104,
          child: ClipRRect(borderRadius: BorderRadius.circular(18), child: art),
        ),
        const SizedBox(width: 16),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 28, height: 1.15, fontWeight: FontWeight.w700),
              ),
              if (count > 0)
                Text(
                  countLabel(count),
                  style: TextStyle(fontSize: 16, color: context.palette.soft),
                ),
            ],
          ),
        ),
      ],
    ),
  );
}

class _FixedListPage extends StatelessWidget {
  const _FixedListPage({
    required this.account,
    required this.art,
    required this.title,
    required this.pick,
    required this.empty,
    required this.listenable,
  });

  final Account account;
  final Widget art;
  final String title;
  final _Pick pick;
  final String empty;
  final Listenable listenable;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(),
    bottomNavigationBar: PlayerBar(account: account),
    body: ListenableBuilder(
      listenable: listenable,
      builder: (context, _) {
        final items = pick();
        return CustomScrollView(
          slivers: [
            SliverToBoxAdapter(
              child: _ListHeader(art: art, title: title, count: items.length),
            ),
            SliverToBoxAdapter(
              child: items.isEmpty ? _Empty(empty) : PlayButtons(account: account, items: items),
            ),
            if (title == 'Descargas' && items.isNotEmpty)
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
          title: _sorting ? _Title(list.name) : null,
          actions: _sorting
              ? [
                  TextButton(
                    onPressed: () => setState(() => _sorting = false),
                    child: const Text('Listo'),
                  ),
                ]
              : [_menu(context, list, items)],
        ),
        body: _sorting
            ? _sortable(context, list, items)
            : CustomScrollView(
                slivers: [
                  SliverToBoxAdapter(
                    child: _ListHeader(
                      art: _Collage(account: account, items: items),
                      title: list.name,
                      count: items.length,
                    ),
                  ),
                  SliverToBoxAdapter(
                    child: items.isEmpty
                        ? const _Empty('Agregale temas desde sus opciones, en Música o en Videos.')
                        : PlayButtons(account: account, items: items),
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
