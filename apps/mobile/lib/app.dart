import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';

import 'account.dart';
import 'api.dart';
import 'brand.dart';
import 'player/media_session.dart';
import 'player/pip.dart';
import 'ui/home_page.dart';
import 'ui/login_page.dart';
import 'ui/player_bar.dart';
import 'ui/theme.dart';

class App extends StatefulWidget {
  const App({
    super.key,
    required this.sessions,
    required this.media,
    required this.floating,
    required this.support,
    required this.temporary,
  });

  final SessionStore sessions;
  final MediaSession media;
  final FloatingVideo floating;
  final Directory support;
  final Directory temporary;

  @override
  State<App> createState() => _AppState();
}

class _AppState extends State<App> with WidgetsBindingObserver {
  Account? _account;
  bool _starting = true;
  String? _notice;
  Uri? _lastServer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_restore());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(_account?.library.refresh());
  }

  Future<void> _restore() async {
    final session = await widget.sessions.read();
    if (session != null) _open(session);
    setState(() => _starting = false);
  }

  void _open(Session session) {
    final account = Account(
      session,
      support: widget.support,
      temporary: widget.temporary,
      onExpired: _expired,
    );
    widget.media.attach(account.player, account.covers);
    widget.floating.attach(account.player);
    account.user.addListener(() {
      if (_account != account) return;
      final Session(:server, :token) = session;
      final user = account.user.value;
      unawaited(widget.sessions.write(Session(server: server, token: token, user: user)));
    });
    unawaited(account.open());
    _lastServer = session.server;
    setState(() => _account = account);
  }

  Future<void> _login(Uri server, String email, String password) async {
    final api = Api(server);
    try {
      final (:token, :user) = await api.login(email, password);
      final session = Session(server: server, token: token, user: user);
      await widget.sessions.write(session);
      _notice = null;
      _open(session);
    } finally {
      api.close();
    }
  }

  void _expired() {
    if (_account == null) return;
    _notice = 'Tu sesión venció. Entrá de nuevo.';
    // Las descargas quedan: son de la misma cuenta que va a volver a entrar.
    unawaited(_leave(forget: false));
  }

  Future<void> _leave({required bool forget}) async {
    final account = _account;
    if (account == null) return;
    setState(() => _account = null);
    widget.media.detach();
    widget.floating.detach();
    await widget.sessions.clear();
    await account.close(forget: forget);
  }

  @override
  Widget build(BuildContext context) {
    final account = _account;
    return MaterialApp(
      // Al entrar o salir se descartan las pantallas abiertas de la cuenta anterior.
      key: ValueKey(account),
      title: brand,
      debugShowCheckedModeBanner: false,
      theme: buildTheme(Brightness.light),
      darkTheme: buildTheme(Brightness.dark),
      home: _starting
          ? const Scaffold()
          : account == null
          ? LoginPage(onLogin: _login, notice: _notice, server: _lastServer)
          : HomePage(account: account, onLogout: () => _leave(forget: true)),
      builder: (context, child) => AnnotatedRegion(
        value: systemBars(Theme.brightnessOf(context)),
        child: account == null
            ? child!
            : ValueListenableBuilder(
                valueListenable: widget.floating.active,
                builder: (context, floating, _) => Stack(
                  children: [
                    // La app sigue armada abajo, así al volver está todo donde estaba.
                    Offstage(
                      offstage: floating,
                      child: FloatingScope(floating: widget.floating, child: child!),
                    ),
                    if (floating)
                      Positioned.fill(
                        child: ColoredBox(color: Colors.black, child: account.player.view()),
                      ),
                  ],
                ),
              ),
      ),
    );
  }
}
