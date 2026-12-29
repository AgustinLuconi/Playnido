import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../api.dart';
import '../models.dart';
import 'actions.dart';
import 'bird.dart';
import 'cover.dart';
import 'media_list.dart';
import 'player_bar.dart';
import 'theme.dart';

enum _Show {
  forYou('Para vos', 'Por ahora no hay nada nuevo para vos. Mirá todo en “Lo nuevo”.'),
  latest('Lo nuevo', 'Todavía no hay nada publicado.'),
  following('Siguiendo', 'Acá aparece lo nuevo de los canales que sigas.');

  const _Show(this.label, this.empty);

  final String label;
  final String empty;
}

/// Lo que publicaron otras personas. Con [query] busca ahí.
class ExploreSliver extends StatefulWidget {
  const ExploreSliver({super.key, required this.account, required this.query});

  final Account account;
  final String query;

  @override
  State<ExploreSliver> createState() => _ExploreSliverState();
}

class _ExploreSliverState extends State<ExploreSliver> {
  var _show = _Show.forYou;

  Future<MediaPage> _load(String? before) async {
    final api = widget.account.api;
    if (_show == _Show.forYou && widget.query.isEmpty) {
      return (items: await api.recommendations(), next: null);
    }
    return api.explore(query: widget.query, following: _show == _Show.following, before: before);
  }

  @override
  Widget build(BuildContext context) {
    final query = widget.query;
    return SliverMainAxisGroup(
      slivers: [
        SliverToBoxAdapter(
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              spacing: 8,
              children: [
                for (final show in _Show.values)
                  ChoiceChip(
                    label: Text(show.label),
                    labelStyle: TextStyle(
                      fontFamily: 'Gabarito',
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: _show == show ? context.palette.shell : context.palette.ink,
                    ),
                    backgroundColor: context.palette.line,
                    selectedColor: context.palette.ink,
                    side: BorderSide.none,
                    shape: const StadiumBorder(),
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
                    showCheckmark: false,
                    selected: _show == show,
                    onSelected: (_) => setState(() => _show = show),
                  ),
              ],
            ),
          ),
        ),
        _PagesSliver(
          key: ValueKey((_show, query)),
          account: widget.account,
          // Espera a que se termine de escribir para no buscar con cada letra.
          wait: query.isEmpty ? Duration.zero : const Duration(milliseconds: 350),
          load: _load,
          empty: query.isEmpty ? _show.empty : 'No encontramos nada con “$query”.',
        ),
      ],
    );
  }
}

/// Trae lo publicado de a partes: pide la que sigue al llegar al final.
class _PagesSliver extends StatefulWidget {
  const _PagesSliver({
    super.key,
    required this.account,
    required this.load,
    required this.empty,
    this.wait = Duration.zero,
  });

  final Account account;
  final Future<MediaPage> Function(String? before) load;
  final String empty;
  final Duration wait;

  @override
  State<_PagesSliver> createState() => _PagesSliverState();
}

class _PagesSliverState extends State<_PagesSliver> {
  final _ids = <String>[];
  String? _next;
  String? _error;
  bool _loading = true;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer(widget.wait, _load);
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await widget.load(_next);
      if (!mounted) return;
      widget.account.library.see(page.items);
      _ids.addAll([for (final item in page.items) item.id].where((id) => !_ids.contains(id)));
      _next = page.next;
    } on ApiException catch (error) {
      _error = error.message;
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.account.library,
    builder: (context, _) {
      final items = widget.account.library.pick(_ids);
      return SliverList.builder(
        itemCount: items.length + 1,
        itemBuilder: (context, index) {
          if (index < items.length) {
            return MediaTile(
              account: widget.account,
              item: items[index],
              large: items[index].isVideo,
              onPlay: () => playFrom(context, widget.account, items, item: items[index]),
            );
          }
          if (_error != null) {
            return Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(_error!, style: const TextStyle(fontSize: 17)),
                  TextButton(onPressed: _load, child: const Text('Reintentar')),
                ],
              ),
            );
          }
          if (_loading) {
            return const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            );
          }
          if (_next != null) {
            // Llegó al final de lo que hay: trae más.
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (!_loading) unawaited(_load());
            });
          }
          if (items.isNotEmpty) return const SizedBox.shrink();
          return Padding(
            padding: const EdgeInsets.fromLTRB(16, 24, 16, 24),
            child: Text(widget.empty, style: TextStyle(fontSize: 19, color: context.palette.soft)),
          );
        },
      );
    },
  );
}

void openChannel(BuildContext context, Account account, Channel channel) => unawaited(
  Navigator.push(
    context,
    MaterialPageRoute<void>(
      builder: (_) => ChannelPage(account: account, channel: channel),
    ),
  ),
);

class ChannelPage extends StatefulWidget {
  const ChannelPage({super.key, required this.account, required this.channel});

  final Account account;

  /// Lo que ya se sabe del canal; lo demás se pide al abrir.
  final Channel channel;

  @override
  State<ChannelPage> createState() => _ChannelPageState();
}

class _ChannelPageState extends State<ChannelPage> {
  Channel? _channel;

  String get _handle => widget.channel.handle;

  @override
  void initState() {
    super.initState();
    unawaited(_refresh());
  }

  Future<void> _refresh() async {
    try {
      final channel = await widget.account.api.channel(_handle);
      if (mounted) setState(() => _channel = channel);
    } on ApiException {
      // El motivo ya lo dice la lista de abajo.
    }
  }

  Future<void> _follow(bool follow) => attempt(context, () async {
    await widget.account.api.setFollow(_handle, follow);
    await _refresh();
  });

  @override
  Widget build(BuildContext context) {
    final channel = _channel;
    return Scaffold(
      appBar: AppBar(),
      bottomNavigationBar: PlayerBar(account: widget.account),
      body: CustomScrollView(
        slivers: [
          SliverToBoxAdapter(
            child: Container(
              margin: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: birdTint(context, _handle),
                borderRadius: BorderRadius.circular(24),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  ClipOval(
                    child: ColoredBox(
                      color: context.palette.lift.withValues(alpha: 0.6),
                      child: SizedBox.square(dimension: 76, child: Bird(id: _handle)),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.channel.name,
                          style: const TextStyle(
                            fontSize: 26,
                            height: 1.15,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          [
                            '@$_handle',
                            if (channel != null)
                              channel.followers == 1
                                  ? '1 seguidor'
                                  : '${channel.followers} seguidores',
                          ].join(', '),
                          style: const TextStyle(fontSize: 16),
                        ),
                        if (channel?.bio case final bio?) ...[
                          const SizedBox(height: 8),
                          Text(bio, style: const TextStyle(fontSize: 17)),
                        ],
                        if (channel != null && !channel.mine) ...[
                          const SizedBox(height: 12),
                          channel.following
                              ? FilledButton(
                                  style: FilledButton.styleFrom(
                                    backgroundColor: context.palette.lift,
                                    foregroundColor: context.palette.ink,
                                  ),
                                  onPressed: () => _follow(false),
                                  child: const Text('Siguiendo'),
                                )
                              : FilledButton(
                                  onPressed: () => _follow(true),
                                  child: const Text('Seguir'),
                                ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          _PagesSliver(
            account: widget.account,
            load: (before) => widget.account.api.channelMedia(_handle, before: before),
            empty: 'Todavía no publicó nada.',
          ),
          const SliverPadding(padding: EdgeInsets.only(bottom: 24)),
        ],
      ),
    );
  }
}

const _licenses = {
  'cc0': 'dominio público (CC0)',
  'cc_by': 'Creative Commons BY',
  'cc_by_sa': 'Creative Commons BY-SA',
};

/// La descripción y el crédito que piden las licencias Creative Commons.
Future<void> showDetails(BuildContext context, Account account, Media item) =>
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (sheet) {
        final license = _licenses[item.license];
        final link = account.api.resolve('/ver/${item.id}').toString();
        return SafeArea(
          top: false,
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    SizedBox.square(
                      dimension: 56,
                      child: Cover(item: item, covers: account.covers),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Text(
                        item.title,
                        style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
                if (item.description case final description?) ...[
                  const SizedBox(height: 14),
                  SelectableText(description, style: const TextStyle(fontSize: 17)),
                ],
                const SizedBox(height: 14),
                SelectableText(
                  license == null
                      ? 'Lo publicó quien tiene los derechos.'
                      : 'De ${item.licenseAuthor}, con licencia $license. '
                            'Lo convertimos para poder reproducirlo acá.'
                            '${item.licenseUrl == null ? '' : '\nOriginal: ${item.licenseUrl}'}',
                  style: TextStyle(fontSize: 16, color: context.palette.soft),
                ),
                const SizedBox(height: 10),
                TextButton.icon(
                  onPressed: () async {
                    await Clipboard.setData(ClipboardData(text: link));
                    if (sheet.mounted) Navigator.pop(sheet);
                    if (context.mounted) say(context, 'Enlace copiado');
                  },
                  icon: const Icon(Icons.link),
                  label: const Text('Copiar enlace'),
                ),
              ],
            ),
          ),
        );
      },
    );

const _reasons = {
  'minors': 'Pone en riesgo a menores',
  'sexual': 'Contenido sexual',
  'violence': 'Violencia',
  'hate': 'Odio o acoso',
  'spam': 'Engaño o spam',
  'other': 'Otra cosa',
};

Future<void> showReport(BuildContext context, Account account, Media item) =>
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (sheet) => ListView(
        shrinkWrap: true,
        children: [
          ListTile(
            title: Text(
              '¿Qué tiene de malo “${item.title}”?',
              style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w700),
            ),
            subtitle: const Text('Si usa algo tuyo sin permiso, hacé el reclamo desde la web.'),
          ),
          for (final MapEntry(key: reason, value: label) in _reasons.entries)
            ListTile(
              title: Text(label),
              onTap: () async {
                Navigator.pop(sheet);
                final sent = await attempt(context, () => account.api.report(item.id, reason));
                if (sent && context.mounted) say(context, 'Gracias. Lo va a revisar una persona.');
              },
            ),
        ],
      ),
    );
