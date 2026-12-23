import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';

import 'account.dart';
import 'app.dart';
import 'player/media_session.dart';
import 'player/pip.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(
    App(
      sessions: const SessionStore(),
      media: await MediaSession.start(),
      floating: FloatingVideo(),
      support: await getApplicationSupportDirectory(),
      temporary: await getTemporaryDirectory(),
    ),
  );
}
