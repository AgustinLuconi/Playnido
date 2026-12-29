import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../brand.dart';
import 'cover.dart';
import 'theme.dart';

class LoginPage extends StatefulWidget {
  const LoginPage({super.key, required this.onLogin, this.notice, this.server});

  final Future<void> Function(Uri server, String email, String password) onLogin;
  final String? notice;
  final Uri? server;

  @override
  State<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends State<LoginPage> {
  late final _server = TextEditingController(text: widget.server?.toString() ?? defaultServer);
  final _email = TextEditingController();
  final _password = TextEditingController();
  late String? _error = widget.notice;
  bool _busy = false;

  @override
  void dispose() {
    _server.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _enter() async {
    final server = parseServer(_server.text);
    if (server == null) {
      setState(
        () => _error = 'Revisá la dirección del servidor. Por internet tiene que ser https.',
      );
      return;
    }
    if (_email.text.trim().isEmpty || _password.text.isEmpty) {
      setState(() => _error = 'Completá tu email y tu contraseña.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.onLogin(server, _email.text.trim(), _password.text);
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: 16,
                  children: [
                    const Row(
                      spacing: 12,
                      children: [
                        Logo(size: 44),
                        Flexible(
                          child: Text(
                            brand,
                            style: TextStyle(fontSize: 44, height: 1, fontWeight: FontWeight.w700),
                          ),
                        ),
                      ],
                    ),
                    Text(
                      'Entrá con la misma cuenta que usás en la web.',
                      style: TextStyle(fontSize: 17, color: palette.soft),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      key: const Key('servidor'),
                      controller: _server,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Dirección del servidor',
                        hintText: '192.168.0.10:8080',
                      ),
                    ),
                    TextField(
                      key: const Key('email'),
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                      autofillHints: const [AutofillHints.username],
                      autocorrect: false,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(labelText: 'Email'),
                    ),
                    TextField(
                      key: const Key('clave'),
                      controller: _password,
                      obscureText: true,
                      autofillHints: const [AutofillHints.password],
                      onSubmitted: (_) => unawaited(_enter()),
                      decoration: const InputDecoration(labelText: 'Contraseña'),
                    ),
                    if (_error != null)
                      Semantics(
                        liveRegion: true,
                        child: Text(_error!, style: TextStyle(fontSize: 16, color: palette.alert)),
                      ),
                    FilledButton(
                      onPressed: _busy ? null : _enter,
                      child: Text(_busy ? 'Entrando…' : 'Entrar'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
