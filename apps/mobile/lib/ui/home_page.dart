import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../brand.dart';
import '../library.dart';
import '../models.dart';
import 'actions.dart';
import 'explore.dart';
import 'lists_page.dart';
import 'media_list.dart';
import 'player_bar.dart';
import 'theme.dart';

enum _Tab { music, videos, lists, explore }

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
    bottomNavigationBar: PlayerBar(account: account),
    body: SafeArea(
      bottom: false,
      child: ListenableBuilder(
        listenable: Listenable.merge([account.library, _query]),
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

  // Al buscar en la biblioteca aparece todo junto, sin importar la sección.
  bool _isActive(_Tab tab) => _tab == tab && (_query.text.isEmpty || tab == _Tab.explore);

  Widget _header(BuildContext context) {
    final palette = context.palette;
    final library = account.library;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text(brand, style: TextStyle(fontSize: 21, fontWeight: FontWeight.w700)),
              ),
              IconButton(
                tooltip: 'Cerrar sesión',
                icon: const Icon(Icons.logout),
                onPressed: _logout,
              ),
            ],
          ),
          const SizedBox(height: 4),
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
          const SizedBox(height: 16),
          Wrap(
            spacing: 14,
            children: [
              for (final (tab, label) in [
                (_Tab.music, 'Música'),
                (_Tab.videos, 'Videos'),
                (_Tab.lists, 'Listas'),
                (_Tab.explore, 'Explorar'),
              ])
                Semantics(
                  button: true,
                  selected: _isActive(tab),
                  child: InkWell(
                    onTap: () {
                      _query.clear();
                      FocusScope.of(context).unfocus();
                      setState(() => _tab = tab);
                    },
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Text(
                        label,
                        style: TextStyle(
                          fontSize: 25,
                          height: 1,
                          letterSpacing: -0.6,
                          fontWeight: FontWeight.w700,
                          color: _isActive(tab)
                              ? palette.ink
                              : palette.soft.withValues(alpha: 0.75),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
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
      SliverToBoxAdapter(
        child: PlayButtons(account: account, items: items),
      ),
      MediaSliver(account: account, items: items),
    ];
  }

  Widget _empty(BuildContext context, String text) => SliverToBoxAdapter(
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
      child: Text(text, style: TextStyle(fontSize: 19, color: context.palette.soft)),
    ),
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
