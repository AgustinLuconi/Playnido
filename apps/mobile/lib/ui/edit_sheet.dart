import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../account.dart';
import '../api.dart';
import '../models.dart';
import '../picture.dart';
import 'cover.dart';
import 'theme.dart';

/// Cambiar el título, el artista, el álbum y la imagen de algo propio.
Future<void> showEdit(BuildContext context, Account account, Media item) =>
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => _EditSheet(account: account, item: item),
    );

class _EditSheet extends StatefulWidget {
  const _EditSheet({required this.account, required this.item});

  final Account account;
  final Media item;

  @override
  State<_EditSheet> createState() => _EditSheetState();
}

class _EditSheetState extends State<_EditSheet> {
  late final _title = TextEditingController(text: widget.item.title);
  late final _artist = TextEditingController(text: widget.item.artist);
  late final _album = TextEditingController(text: widget.item.album);

  /// La imagen recién elegida, y si se sacó la que tenía.
  Uint8List? _picture;
  bool _removed = false;
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _title.dispose();
    _artist.dispose();
    _album.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    try {
      final picture = await pickPicture();
      if (picture == null || !mounted) return;
      setState(() {
        _picture = picture;
        _error = null;
      });
    } on PlatformException {
      if (mounted) setState(() => _error = 'No pudimos leer esa imagen. Probá con otra.');
    }
  }

  Future<void> _save() async {
    if (_title.text.trim().isEmpty) {
      return setState(() => _error = 'Escribí un título.');
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.account.library.edit(
        widget.item,
        title: _title.text.trim(),
        artist: _artist.text.trim(),
        album: _album.text.trim(),
        picture: _picture,
        removePicture: _removed,
      );
      if (mounted) Navigator.pop(context);
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = error.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final picture = _picture;
    final hasPicture = picture != null || (item.coverUrl != null && !_removed);
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 12,
          children: [
            Text(
              item.isVideo ? 'Editar video' : 'Editar tema',
              style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
            ),
            Row(
              spacing: 16,
              children: [
                SizedBox.square(
                  dimension: 112,
                  child: picture == null
                      ? Cover(
                          item: _removed ? item.withoutCover() : item,
                          covers: widget.account.covers,
                        )
                      : ClipRRect(
                          borderRadius: BorderRadius.circular(10),
                          child: Image.memory(
                            picture,
                            fit: BoxFit.cover,
                            semanticLabel: 'La imagen elegida',
                          ),
                        ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      TextButton.icon(
                        onPressed: _saving ? null : () => unawaited(_pick()),
                        icon: const Icon(Icons.add_photo_alternate_outlined),
                        label: const Text('Cambiar imagen'),
                      ),
                      if (hasPicture)
                        TextButton.icon(
                          style: TextButton.styleFrom(foregroundColor: context.palette.alert),
                          onPressed: _saving
                              ? null
                              : () => setState(() {
                                  _picture = null;
                                  _removed = item.coverUrl != null;
                                }),
                          icon: const Icon(Icons.close),
                          label: const Text('Quitar imagen'),
                        ),
                    ],
                  ),
                ),
              ],
            ),
            _field(_title, 'Título'),
            _field(_artist, item.isVideo ? 'Canal o autor' : 'Artista'),
            if (!item.isVideo) _field(_album, 'Álbum'),
            if (_error != null) Text(_error!, style: TextStyle(color: context.palette.alert)),
            FilledButton(
              onPressed: _saving ? null : () => unawaited(_save()),
              child: Text(_saving ? 'Guardando…' : 'Guardar'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _field(TextEditingController controller, String label) => TextField(
    controller: controller,
    enabled: !_saving,
    textCapitalization: TextCapitalization.sentences,
    inputFormatters: [LengthLimitingTextInputFormatter(200)],
    decoration: InputDecoration(labelText: label),
  );
}
