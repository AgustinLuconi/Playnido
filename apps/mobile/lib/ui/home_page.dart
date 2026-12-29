import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../brand.dart';
import '../library.dart';
import '../models.dart';
import 'actions.dart';
import 'bird.dart';
import 'cover.dart';
import 'explore.dart';
import 'lists_page.dart';
import 'media_list.dart';
import 'player_bar.dart';
import 'theme.dart';

enum _Tab {
  music('Música', Icons.music_note_outlined, Icons.music_note),
  videos('Videos', Icons.movie_outlined, Icons.movie),
  lists('Listas', Icons.queue_music_outlined, Icons.queue_music),
  explore('Explorar', Icons.explore_outlined, Icons.explore);

  const _Tab(this.label, this.icon, this.selectedIcon);

  final String label;
  final IconData icon;
  final IconData selectedIcon;
}

class HomePage extends StatefulWidget {
  const HomePage({super.key, required this.account, required this.onLogout});

  final Account account;
  final Future<void> Function() onLogout;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  final _query = TextEditingController();
  var _tab = _Tab.music;

  /// Cambia al deslizar para actualizar, para que Explorar vuelva a pedir todo.
  var _reloads = 0;

  Account get account => widget.account;

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  Future<void> _logout() async {
    final sure = await confirm(
      context,
      title: '¿Cerrar sesión?',
      text: 'Se borran las descargas de este teléfono. Tu biblioteca sigue en el servidor.',
      action: 'Cerrar sesión',
    );
    if (sure) await widget.onLogout();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    bottomNavigationBar: _bottom(context),
    body: SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: Listenable.merge([account.library, account.user, _query]),
        builder: (context, _) => RefreshIndicator(
          onRefresh: () async {
            setState(() => _reloads++);
            await account.library.refresh();
          },
          child: CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverToBoxAdapter(child: _header(context)),
              ..._content(context),
              const SliverPadding(padding: EdgeInsets.only(bottom: 24)),
            ],
          ),
        ),
      ),
    ),
  );

  /// Lo que suena y, debajo, las secciones al alcance del pulgar.
  Widget _bottom(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    children: [
      PlayerBar(account: account, atBottom: false),
      DecoratedBox(
        decoration: BoxDecoration(
          color: context.palette.lift,
          border: Border(top: BorderSide(color: context.palette.line)),
        ),
        child: NavigationBar(
          selectedIndex: _tab.index,
          onDestinationSelected: (index) {
            _query.clear();
            FocusScope.of(context).unfocus();
            setState(() => _tab = _Tab.values[index]);
          },
          destinations: [
            for (final tab in _Tab.values)
              NavigationDestination(
                icon: Icon(tab.icon),
                selectedIcon: Icon(tab.selectedIcon),
                label: tab.label,
              ),
          ],
        ),
      ),
    ],
  );

  void _showAccount() => unawaited(
    showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: _AccountBird(user: account.user.value, size: 52),
              title: Text(
                account.user.value.name,
                style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700),
              ),
              subtitle: Text(account.user.value.email),
            ),
            const SizedBox(height: 8),
            ListTile(
              leading: const Icon(Icons.logout),
              title: const Text('Cerrar sesión'),
              onTap: () {
                Navigator.pop(sheet);
                unawaited(_logout());
              },
            ),
            const SizedBox(height: 12),
          ],
        ),
      ),
    ),
  );

  Widget _header(BuildContext context) {
    final library = account.library;
    // Al buscar en la biblioteca aparece todo junto, sin importar la sección.
    final everything = _query.text.isNotEmpty && _tab != _Tab.explore;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 4),
          Row(
            children: [
              const Logo(),
              const SizedBox(width: 10),
              const Expanded(
                child: Text(brand, style: TextStyle(fontSize: 21, fontWeight: FontWeight.w700)),
              ),
              IconButton(
                tooltip: 'Tu cuenta',
                padding: EdgeInsets.zero,
                icon: _AccountBird(user: account.user.value, size: 40),
                onPressed: _showAccount,
              ),
            ],
          ),
          const SizedBox(height: 4),
          Semantics(
            header: true,
            child: Text(
              everything ? 'Tu biblioteca' : _tab.label,
              style: const TextStyle(
                fontSize: 32,
                height: 1.15,
                letterSpacing: -0.6,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _query,
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              hintText: _tab == _Tab.explore
                  ? 'Buscar en Explorar'
                  : 'Buscar título, artista o álbum',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: _query.text.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'Borrar la búsqueda',
                      icon: const Icon(Icons.close),
                      onPressed: _query.clear,
                    ),
              contentPadding: EdgeInsets.zero,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(28),
                borderSide: BorderSide.none,
              ),
            ),
          ),
          if (library.offline)
            _Notice(
              icon: Icons.cloud_off,
              text: 'Sin conexión. Podés escuchar lo que descargaste.',
              onRetry: library.refresh,
            )
          else if (library.error != null)
            _Notice(icon: Icons.error_outline, text: library.error!, onRetry: library.refresh),
          const SizedBox(height: 8),
        ],
      ),
    );
  }

  List<Widget> _content(BuildContext context) {
    final library = account.library;
    if (_tab == _Tab.explore) {
      return [ExploreSliver(key: ValueKey(_reloads), account: account, query: _query.text.trim())];
    }
    if (!library.loaded) {
      return [
        if (library.error == null)
          const SliverFillRemaining(
            hasScrollBody: false,
            child: Center(child: CircularProgressIndicator()),
          ),
      ];
    }
    final query = _query.text.trim();
    if (query.isNotEmpty) {
      final found = search(library.all, query);
      if (found.isEmpty) return [_empty(context, 'No hay nada con “$query” en tu biblioteca.')];
      return [MediaSliver(account: account, items: found)];
    }
    if (_tab == _Tab.lists) return [ListsSliver(account: account)];
    final List<Media> items = _tab == _Tab.music ? library.music : library.videos;
    if (items.isEmpty) {
      return [
        _empty(
          context,
          _tab == _Tab.music
              ? 'Todavía no hay música. Subí la tuya desde la web y aparece acá.'
              : 'Todavía no hay videos. Subí los tuyos desde la web y aparecen acá.',
        ),
      ];
    }
    return [
      if (_tab == _Tab.music && items.length > 1)
        SliverToBoxAdapter(
          child: PlayAllRow(account: account, items: items),
        ),
      MediaSliver(account: account, items: items, large: _tab == _Tab.videos),
    ];
  }

  Widget _empty(BuildContext context, String text) => SliverToBoxAdapter(
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
      child: Text(text, style: TextStyle(fontSize: 19, color: context.palette.soft)),
    ),
  );
}

/// Cada persona es un ave, la misma que se ve en su canal.
class _AccountBird extends StatelessWidget {
  const _AccountBird({required this.user, required this.size});

  final User user;
  final double size;

  String get _id => user.handle ?? user.id;

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    clipBehavior: Clip.antiAlias,
    decoration: BoxDecoration(color: birdTint(context, _id), shape: BoxShape.circle),
    child: Bird(id: _id),
  );
}

class _Notice extends StatelessWidget {
  const _Notice({required this.icon, required this.text, required this.onRetry});

  final IconData icon;
  final String text;
  final Future<void> Function() onRetry;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Icon(icon, size: 20, color: context.palette.soft),
      const SizedBox(width: 10),
      Expanded(child: Text(text, style: const TextStyle(fontSize: 16))),
      TextButton(onPressed: () => unawaited(onRetry()), child: const Text('Reintentar')),
    ],
  );
}
