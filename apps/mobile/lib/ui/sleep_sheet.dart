import 'package:material_ui/material_ui.dart';

import '../player/player.dart';
import 'theme.dart';

/// Lo que dice el botón: hasta qué hora suena, o cómo se llama si no está puesto.
String sleepLabel(Player player) {
  final until = player.sleepAt;
  if (until == null) return player.sleepAtEnd ? 'Al terminar' : 'Dormir';
  return 'Hasta las ${until.hour}:${until.minute.toString().padLeft(2, '0')}';
}

/// Para dormirse escuchando: en cuánto se apaga sola.
Future<void> showSleep(BuildContext context, Player player) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  useSafeArea: true,
  showDragHandle: true,
  builder: (sheet) {
    final kind = (player.current?.isVideo ?? false) ? 'video' : 'tema';
    Widget option(String label, VoidCallback action, {bool chosen = false, Color? color}) =>
        ListTile(
          title: Text(label, style: TextStyle(color: color)),
          trailing: chosen ? const Icon(Icons.check, semanticLabel: 'Elegido') : null,
          onTap: () {
            action();
            Navigator.pop(sheet);
          },
        );
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const ListTile(
              title: Text(
                'Temporizador',
                style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700),
              ),
              subtitle: Text('La música baja de a poco y se apaga sola.'),
            ),
            for (final minutes in const [15, 30, 45])
              option('En $minutes minutos', () => player.sleepIn(Duration(minutes: minutes))),
            option('En 1 hora', () => player.sleepIn(const Duration(hours: 1))),
            option('Al terminar este $kind', player.sleepWhenDone, chosen: player.sleepAtEnd),
            if (player.sleepAt != null || player.sleepAtEnd)
              option('Quitar el temporizador', player.cancelSleep, color: sheet.palette.alert),
            const SizedBox(height: 8),
          ],
        ),
      ),
    );
  },
);
