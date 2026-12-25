import 'dart:async';
import 'dart:math';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../models.dart';
import '../player/pip.dart';
import '../player/player.dart';
import '../player/queue.dart';
import 'actions.dart';
import 'cover.dart';
import 'lyrics_view.dart';
import 'player_bar.dart';
import 'theme.dart';

void openPlayer(BuildContext context, Account account) {
  final floating = context.findAncestorWidgetOfExactType<FloatingScope>()?.floating;
  unawaited(
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => PlayerPage(account: account, floating: floating),
      ),
    ),
  );
}

class PlayerPage extends StatefulWidget {
  const PlayerPage({super.key, required this.account, this.floating});

  final Account account;
  final FloatingVideo? floating;

  @override
  State<PlayerPage> createState() => _PlayerPageState();
}

class _PlayerPageState extends State<PlayerPage> {
  Player get player => widget.account.player;
  bool _lyrics = false;

  @override
  void initState() {
    super.initState();
    player.addListener(_closeIfEmpty);
  }

  @override
  void dispose() {
    player.removeListener(_closeIfEmpty);
    unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
    super.dispose();
  }

  void _closeIfEmpty() {
    if (player.current == null && mounted) Navigator.maybePop(context);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([player, widget.account.library]),
    builder: (context, _) {
      final item = player.current;
      if (item == null) return const Scaffold();
      final sideways = MediaQuery.orientationOf(context) == Orientation.landscape;
      final wholeScreen = sideways && player.showsVideo;
      unawaited(
        SystemChrome.setEnabledSystemUIMode(
          wholeScreen ? SystemUiMode.immersiveSticky : SystemUiMode.edgeToEdge,
        ),
      );
      if (wholeScreen) {
        return Scaffold(
          backgroundColor: Colors.black,
          body: _WholeScreen(player: player),
        );
      }
      final page = Scaffold(
        backgroundColor: Colors.transparent,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          leading: IconButton(
            tooltip: 'Volver a la biblioteca',
            icon: const Icon(Icons.keyboard_arrow_down, size: 32),
            onPressed: () => Navigator.pop(context),
          ),
          actions: _tools(context, item),
        ),
        body: SafeArea(
          child: sideways
              ? Row(
                  children: [
                    Expanded(child: _picture(item)),
                    Expanded(child: SingleChildScrollView(child: _controls(context, item))),
                  ],
                )
              : Column(
                  children: [
                    Expanded(child: _picture(item)),
                    _controls(context, item),
                    const SizedBox(height: 8),
                  ],
                ),
        ),
      );
      return player.showsVideo
          ? ColoredBox(color: context.palette.shell, child: page)
          : _Backdrop(account: widget.account, item: item, child: page);
    },
  );

  List<Widget> _tools(BuildContext context, Media item) => [
    if (player.canAudioOnly)
      IconButton(
        tooltip: player.audioOnly ? 'Ver el video' : 'Solo audio',
        icon: Icon(player.audioOnly ? Icons.videocam : Icons.headphones),
        onPressed: () => player.setAudioOnly(!player.audioOnly),
      ),
    if (player.showsVideo && widget.floating != null)
      IconButton(
        tooltip: 'Ventana flotante',
        icon: const Icon(Icons.picture_in_picture_alt),
        onPressed: widget.floating!.open,
      ),
    if (player.qualities.isNotEmpty)
      PopupMenuButton<int>(
        tooltip: 'Calidad',
        icon: const Icon(Icons.tune),
        initialValue: player.quality ?? 0,
        onSelected: (height) => player.setQuality(height == 0 ? null : height),
        itemBuilder: (_) => [
          const PopupMenuItem(value: 0, child: Text('Automática')),
          for (final height in player.qualities)
            PopupMenuItem(value: height, child: Text('${height}p')),
        ],
      ),
    IconButton(
      tooltip: 'Más opciones',
      icon: const Icon(Icons.more_vert),
      onPressed: () => showItemMenu(context, widget.account, item),
    ),
  ];

  Widget _picture(Media item) => _lyrics && item.hasLyrics
      ? LyricsView(key: ValueKey(item.id), account: widget.account, item: item)
      : player.showsVideo
      ? ColoredBox(color: Colors.black, child: player.view())
      : Padding(
          padding: const EdgeInsets.all(24),
          child: WithCover(
            item: item,
            covers: widget.account.covers,
            builder: (context, file) => file == null
                ? _RockingEgg(id: item.id, moving: player.wanted)
                : Center(
                    child: AspectRatio(
                      aspectRatio: 1,
                      child: Cover(item: item, covers: widget.account.covers, radius: 18),
                    ),
                  ),
          ),
        );

  Widget _controls(BuildContext context, Media item) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 20),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    item.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 27, height: 1.15, fontWeight: FontWeight.w700),
                  ),
                  if (item.artist != null)
                    Text(
                      item.artist!,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 18),
                    ),
                ],
              ),
            ),
            IconButton(
              tooltip: item.favorite ? 'Sacar de favoritos' : 'Agregar a favoritos',
              icon: Icon(
                item.favorite ? Icons.favorite : Icons.favorite_border,
                color: item.favorite ? context.palette.yolk : null,
              ),
              onPressed: () =>
                  attempt(context, () => widget.account.library.setFavorite(item, !item.favorite)),
            ),
          ],
        ),
        if (player.error != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(
              player.error!,
              style: TextStyle(fontSize: 16, color: context.palette.alert),
            ),
          ),
        const SizedBox(height: 8),
        SliderTheme(
          data: _slider(context),
          child: SeekBar(player: player, color: context.palette.ink),
        ),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            IconButton(
              tooltip: 'Mezclar',
              isSelected: player.queue.shuffled,
              style: _chosen(context, player.queue.shuffled),
              icon: const Icon(Icons.shuffle),
              onPressed: () => player.setShuffled(!player.queue.shuffled),
            ),
            ..._mainButtons(player),
            IconButton(
              tooltip: switch (player.repeat) {
                Repeat.off => 'Repetir todo',
                Repeat.all => 'Repetir este',
                Repeat.one => 'No repetir',
              },
              style: _chosen(context, player.repeat != Repeat.off),
              icon: Icon(player.repeat == Repeat.one ? Icons.repeat_one : Icons.repeat),
              onPressed: () =>
                  player.setRepeat(Repeat.values[(player.repeat.index + 1) % Repeat.values.length]),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Center(
          child: Wrap(
            alignment: WrapAlignment.center,
            children: [
              if (item.hasLyrics)
                _labeled(
                  context,
                  tooltip: _lyrics ? 'Cerrar la letra' : 'Letra',
                  label: 'Letra',
                  icon: Icons.lyrics_outlined,
                  chosen: _lyrics,
                  onPressed: () => setState(() => _lyrics = !_lyrics),
                ),
              _labeled(
                context,
                tooltip: 'Lo que sigue',
                label: 'Lo que sigue',
                icon: Icons.queue_music,
                onPressed: () => _showQueue(context),
              ),
            ],
          ),
        ),
      ],
    ),
  );

  Widget _labeled(
    BuildContext context, {
    required String tooltip,
    required String label,
    required IconData icon,
    required VoidCallback onPressed,
    bool chosen = false,
  }) => Tooltip(
    message: tooltip,
    child: TextButton.icon(
      style: TextButton.styleFrom(
        minimumSize: const Size(0, 48),
        foregroundColor: chosen ? context.palette.shell : context.palette.ink,
        backgroundColor: chosen ? context.palette.ink : null,
      ),
      onPressed: onPressed,
      icon: Icon(icon),
      label: Text(label),
    ),
  );

  void _showQueue(BuildContext context) => unawaited(
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) =>
          FractionallySizedBox(heightFactor: 0.75, child: _QueueSheet(account: widget.account)),
    ),
  );
}

/// La barra de avance, con un riel que se ve sobre cualquier color.
SliderThemeData _slider(BuildContext context) {
  final theme = SliderTheme.of(context);
  return theme.copyWith(inactiveTrackColor: context.palette.ink.withValues(alpha: 0.22));
}

/// Marca lo que está prendido de forma que se vea sobre cualquier color.
ButtonStyle? _chosen(BuildContext context, bool chosen) => chosen
    ? IconButton.styleFrom(
        backgroundColor: context.palette.ink,
        foregroundColor: context.palette.shell,
      )
    : null;

/// El fondo toma el color del huevo, o el de la tapa muy desenfocada.
class _Backdrop extends StatelessWidget {
  const _Backdrop({required this.account, required this.item, required this.child});

  final Account account;
  final Media item;
  final Widget child;

  @override
  Widget build(BuildContext context) => WithCover(
    item: item,
    covers: account.covers,
    builder: (context, file) {
      final palette = context.palette;
      final dark = Theme.of(context).brightness == Brightness.dark;
      return Stack(
        fit: StackFit.expand,
        children: [
          ColoredBox(
            color: file == null
                ? eggTint(context, item.id, amount: dark ? 0.45 : 0.6)
                : palette.shell,
          ),
          // Al agrandar una imagen diminuta queda desenfocada sin gastar en un filtro.
          if (file != null)
            Opacity(
              opacity: 0.32,
              child: Image.file(
                file,
                fit: BoxFit.cover,
                cacheWidth: 12,
                filterQuality: FilterQuality.high,
                gaplessPlayback: true,
                excludeFromSemantics: true,
                errorBuilder: (_, _, _) => const SizedBox.shrink(),
              ),
            ),
          KeyedSubtree(key: const ValueKey('pantalla'), child: child),
        ],
      );
    },
  );
}

/// Mientras suena, el huevo se hamaca como si estuviera por nacer algo.
class _RockingEgg extends StatefulWidget {
  const _RockingEgg({required this.id, required this.moving});

  final String id;
  final bool moving;

  @override
  State<_RockingEgg> createState() => _RockingEggState();
}

class _RockingEggState extends State<_RockingEgg> with SingleTickerProviderStateMixin {
  late final _swing = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 2400),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _update();
  }

  @override
  void didUpdateWidget(_RockingEgg old) {
    super.didUpdateWidget(old);
    _update();
  }

  void _update() {
    if (widget.moving && !MediaQuery.disableAnimationsOf(context)) {
      if (!_swing.isAnimating) unawaited(_swing.repeat());
    } else {
      _swing.stop();
    }
  }

  @override
  void dispose() {
    _swing.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: _swing,
    builder: (context, egg) => Transform.rotate(
      angle: sin(_swing.value * 2 * pi) * 4 * pi / 180,
      alignment: const Alignment(0, 0.7),
      child: egg,
    ),
    child: RepaintBoundary(child: Egg(id: widget.id)),
  );
}

List<Widget> _mainButtons(Player player, {Color? color}) => [
  IconButton(
    tooltip: 'Anterior',
    iconSize: 40,
    color: color,
    icon: const Icon(Icons.skip_previous),
    onPressed: player.previous,
  ),
  IconButton.filled(
    tooltip: player.wanted ? 'Pausar' : 'Reproducir',
    iconSize: 44,
    padding: const EdgeInsets.all(14),
    icon: player.loading
        ? const SizedBox.square(
            dimension: 44,
            child: Padding(padding: EdgeInsets.all(6), child: CircularProgressIndicator()),
          )
        : Icon(player.wanted ? Icons.pause : Icons.play_arrow),
    onPressed: player.toggle,
  ),
  IconButton(
    tooltip: 'Siguiente',
    iconSize: 40,
    color: color,
    icon: const Icon(Icons.skip_next),
    onPressed: player.hasNext ? player.next : null,
  ),
];

class SeekBar extends StatefulWidget {
  const SeekBar({super.key, required this.player, this.color});

  final Player player;
  final Color? color;

  @override
  State<SeekBar> createState() => _SeekBarState();
}

class _SeekBarState extends State<SeekBar> {
  /// Mientras se arrastra, la barra sigue al dedo y no a lo que suena.
  double? _dragging;

  @override
  Widget build(BuildContext context) => ValueListenableBuilder(
    valueListenable: widget.player.position,
    builder: (context, position, _) {
      final total = widget.player.duration;
      final max = total.inMilliseconds.toDouble();
      final value = (_dragging ?? position.inMilliseconds.toDouble()).clamp(0.0, max);
      final style = TextStyle(
        fontSize: 14,
        color: widget.color ?? context.palette.soft,
        fontFeatures: const [FontFeature.tabularFigures()],
      );
      String label(double milliseconds) => formatTime(Duration(milliseconds: milliseconds.round()));
      return Column(
        children: [
          Slider(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 14),
            thumbColor: widget.color,
            max: max > 0 ? max : 1,
            value: value,
            semanticFormatterCallback: (value) => '${label(value)} de ${formatTime(total)}',
            onChanged: max > 0 ? (value) => setState(() => _dragging = value) : null,
            onChangeEnd: (value) {
              unawaited(widget.player.seek(Duration(milliseconds: value.round())));
              setState(() => _dragging = null);
            },
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(label(value), style: style),
              Text(formatTime(total), style: style),
            ],
          ),
        ],
      );
    },
  );
}

/// El video con el teléfono acostado. Al tocar aparecen los controles un rato.
class _WholeScreen extends StatefulWidget {
  const _WholeScreen({required this.player});

  final Player player;

  @override
  State<_WholeScreen> createState() => _WholeScreenState();
}

class _WholeScreenState extends State<_WholeScreen> {
  bool _visible = false;
  Timer? _hide;

  @override
  void dispose() {
    _hide?.cancel();
    super.dispose();
  }

  void _show(bool visible) {
    _hide?.cancel();
    setState(() => _visible = visible);
    if (visible) {
      _hide = Timer(const Duration(seconds: 4), () => setState(() => _visible = false));
    }
  }

  @override
  Widget build(BuildContext context) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: () => _show(!_visible),
    child: Stack(
      fit: StackFit.expand,
      children: [
        widget.player.view(),
        if (_visible)
          Listener(
            onPointerUp: (_) => _show(true),
            child: ColoredBox(
              color: const Color(0x99000000),
              child: SafeArea(
                minimum: const EdgeInsets.all(20),
                child: Column(
                  children: [
                    const Spacer(),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      spacing: 32,
                      children: _mainButtons(widget.player, color: Colors.white),
                    ),
                    const Spacer(),
                    SeekBar(player: widget.player, color: Colors.white),
                  ],
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

class _QueueSheet extends StatelessWidget {
  const _QueueSheet({required this.account});

  final Account account;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge([account.player, account.library]),
    builder: (context, _) {
      final player = account.player;
      final upcoming = player.queue.upcoming;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Text(
              'Lo que sigue',
              style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
            ),
          ),
          SwitchListTile(
            title: const Text('Al terminar, seguir con cosas parecidas'),
            value: account.library.autoplay,
            onChanged: player.setAutoplay,
          ),
          if (upcoming.isEmpty)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                'No hay nada después de este tema.',
                style: TextStyle(fontSize: 17, color: context.palette.soft),
              ),
            ),
          Expanded(
            child: ReorderableListView.builder(
              itemCount: upcoming.length,
              onReorderItem: player.moveInQueue,
              buildDefaultDragHandles: false,
              itemBuilder: (context, index) {
                final entry = upcoming[index];
                final item = account.library[entry.id];
                if (item == null) return SizedBox.shrink(key: ValueKey(entry.key));
                return ListTile(
                  key: ValueKey(entry.key),
                  leading: SizedBox.square(
                    dimension: 44,
                    child: Cover(item: item, covers: account.covers),
                  ),
                  title: Text(item.title, maxLines: 1, overflow: TextOverflow.ellipsis),
                  subtitle: item.artist == null ? null : Text(item.artist!, maxLines: 1),
                  onTap: () => player.playAt(player.queue.index + 1 + index),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        tooltip: 'Sacar ${item.title} de la cola',
                        icon: const Icon(Icons.close),
                        onPressed: () => player.removeFromQueue(entry.key),
                      ),
                      ReorderableDragStartListener(
                        index: index,
                        child: const Icon(Icons.drag_handle, semanticLabel: 'Mover'),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
        ],
      );
    },
  );
}
