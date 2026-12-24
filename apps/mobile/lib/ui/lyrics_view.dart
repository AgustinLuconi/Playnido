import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../api.dart';
import '../lyrics.dart';
import '../models.dart';
import 'theme.dart';

/// La letra de lo que suena. Si tiene tiempos, acompaña a la música y se puede tocar una línea.
class LyricsView extends StatefulWidget {
  const LyricsView({super.key, required this.account, required this.item});

  final Account account;
  final Media item;

  @override
  State<LyricsView> createState() => _LyricsViewState();
}

class _LyricsViewState extends State<LyricsView> {
  late final Future<List<LyricLine>> _lines = widget.account.lyrics.get(widget.item);
  final _currentKey = GlobalKey();
  int _shown = -1;

  void _follow(int current) {
    if (current == _shown) return;
    _shown = current;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final line = _currentKey.currentContext;
      if (line == null || !line.mounted) return;
      unawaited(
        Scrollable.ensureVisible(
          line,
          alignment: 0.4,
          duration: MediaQuery.disableAnimationsOf(line)
              ? Duration.zero
              : const Duration(milliseconds: 300),
        ),
      );
    });
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: _lines,
    builder: (context, found) {
      if (found.hasError) {
        final error = found.error;
        return Center(
          child: Text(
            error is ApiException ? error.message : 'No pudimos abrir la letra.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 17, color: context.palette.soft),
          ),
        );
      }
      if (!found.hasData) return const Center(child: CircularProgressIndicator());
      final lines = found.data!;
      final player = widget.account.player;
      return ValueListenableBuilder(
        valueListenable: player.position,
        builder: (context, position, _) {
          final current = lineAt(lines, position);
          _follow(current);
          return SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 120),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (index, line) in lines.indexed)
                  InkWell(
                    key: index == current ? _currentKey : null,
                    onTap: line.at == null ? null : () => player.seek(line.at!),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      child: Text(
                        line.text.isEmpty && line.at != null ? '♪' : line.text,
                        style: TextStyle(
                          fontSize: 23,
                          height: 1.25,
                          fontWeight: FontWeight.w600,
                          color: line.at == null || index == current
                              ? context.palette.ink
                              : context.palette.soft.withValues(alpha: 0.75),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      );
    },
  );
}
