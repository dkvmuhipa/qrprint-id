import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

void main() {
  runApp(const NgeprintListenerApp());
}

class NgeprintPalette {
  static const bg = Color(0xFFF7F4EE);
  static const surface = Color(0xFFFDFBF7);
  static const surfaceSubtle = Color(0xFFEFE9DF);
  static const border = Color(0xFFE4DDD2);
  static const ink = Color(0xFF1F1B16);
  static const muted = Color(0xFF6B6257);
  static const accent = Color(0xFFD9381E);
  static const success = Color(0xFF15803D);
  static const successBg = Color(0xFFECFDF3);
  static const warning = Color(0xFFB45309);
  static const warningBg = Color(0xFFFEF3C7);
}

class NgeprintListenerApp extends StatelessWidget {
  const NgeprintListenerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Ngeprint Listener',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        scaffoldBackgroundColor: NgeprintPalette.bg,
        colorScheme: ColorScheme.fromSeed(
          seedColor: NgeprintPalette.accent,
          surface: NgeprintPalette.surface,
        ),
        appBarTheme: const AppBarTheme(
          backgroundColor: NgeprintPalette.bg,
          foregroundColor: NgeprintPalette.ink,
          elevation: 0,
          scrolledUnderElevation: 0,
        ),
      ),
      home: const ListenerHomePage(),
    );
  }
}

class ListenerHomePage extends StatefulWidget {
  const ListenerHomePage({super.key});

  @override
  State<ListenerHomePage> createState() => _ListenerHomePageState();
}

class _ListenerHomePageState extends State<ListenerHomePage>
    with WidgetsBindingObserver {
  static const _channel = MethodChannel('id.gellona.ngeprint_listener/bridge');
  static const _quickTestAmounts = ['1537', '5012', '10025'];

  final _serverUrlCtrl = TextEditingController();
  final _agentKeyCtrl = TextEditingController();
  final _testAmountCtrl = TextEditingController(text: '1537');

  bool _hasPermission = false;
  bool _isServiceConnected = false;
  bool _enabled = true;
  bool _filterAllRp = true;
  bool _saving = false;
  bool _testing = false;
  bool _rebindBusy = false;
  bool _obscureAgentKey = true;
  int _tabIndex = 0;
  bool _tabUserSelected = false;
  String? _statusMessage;
  bool _statusIsError = false;
  List<Map<String, dynamic>> _logs = [];
  Timer? _autoRefreshTimer;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _loadAll();
    _autoRefreshTimer = Timer.periodic(
      const Duration(seconds: 15),
      (_) => _refreshStatusAndLogs(),
    );
  }

  @override
  void dispose() {
    _autoRefreshTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _serverUrlCtrl.dispose();
    _agentKeyCtrl.dispose();
    _testAmountCtrl.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshStatusAndLogs(reloadConfig: true);
    }
  }

  Future<void> _loadAll() async {
    try {
      final hasPerm =
          await _channel.invokeMethod<bool>('isNotificationAccessEnabled') ??
              false;
      final isBound =
          await _channel.invokeMethod<bool>('isServiceConnected') ?? false;
      final config =
          await _channel.invokeMapMethod<String, dynamic>('getConfig') ?? {};
      final logsJson =
          await _channel.invokeMethod<String>('getLogs') ?? '[]';
      final pairMsg =
          await _channel.invokeMethod<String>('consumePendingPairMessage');

      final parsedLogs = (jsonDecode(logsJson) as List<dynamic>)
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();

      final loadedUrl = (config['serverUrl'] as String?) ?? '';
      final loadedKey = (config['agentKey'] as String?) ?? '';
      final hasCfg = loadedUrl.trim().isNotEmpty && loadedKey.trim().isNotEmpty;

      if (!mounted) return;
      setState(() {
        _hasPermission = hasPerm;
        _isServiceConnected = isBound;
        _serverUrlCtrl.text = loadedUrl;
        _agentKeyCtrl.text = loadedKey;
        _enabled = (config['enabled'] as bool?) ?? true;
        _filterAllRp = (config['filterAllRp'] as bool?) ?? true;
        _logs = parsedLogs;
        if (!_tabUserSelected) {
          _tabIndex = hasCfg ? 0 : 1;
        }
        if (pairMsg != null && pairMsg.isNotEmpty) {
          _statusMessage = pairMsg;
          _statusIsError = false;
        }
      });
    } catch (e) {
      _showBanner('Gagal memuat konfigurasi: $e', isError: true);
    }
  }

  Future<void> _refreshStatusAndLogs({bool reloadConfig = false}) async {
    try {
      final hasPerm =
          await _channel.invokeMethod<bool>('isNotificationAccessEnabled') ??
              false;
      final isBound =
          await _channel.invokeMethod<bool>('isServiceConnected') ?? false;
      final logsJson =
          await _channel.invokeMethod<String>('getLogs') ?? '[]';
      final parsedLogs = (jsonDecode(logsJson) as List<dynamic>)
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();

      Map<String, dynamic>? config;
      String? pairMsg;
      if (reloadConfig) {
        pairMsg =
            await _channel.invokeMethod<String>('consumePendingPairMessage');
        if (pairMsg != null && pairMsg.isNotEmpty) {
          config =
              await _channel.invokeMapMethod<String, dynamic>('getConfig') ??
                  {};
        }
      }

      if (!mounted) return;
      setState(() {
        _hasPermission = hasPerm;
        _isServiceConnected = isBound;
        _logs = parsedLogs;
        if (config != null) {
          _serverUrlCtrl.text = (config['serverUrl'] as String?) ?? '';
          _agentKeyCtrl.text = (config['agentKey'] as String?) ?? '';
          _enabled = (config['enabled'] as bool?) ?? true;
          _filterAllRp = (config['filterAllRp'] as bool?) ?? true;
        }
        if (pairMsg != null && pairMsg.isNotEmpty) {
          _statusMessage = pairMsg;
          _statusIsError = false;
        }
      });
    } catch (_) {}
  }

  void _showBanner(String message, {bool isError = false}) {
    if (!mounted) return;
    setState(() {
      _statusMessage = message;
      _statusIsError = isError;
    });
  }

  Future<void> _saveConfig() async {
    final serverUrl = _serverUrlCtrl.text.trim();
    final agentKey = _agentKeyCtrl.text.trim();
    if (serverUrl.isEmpty || !serverUrl.startsWith('http')) {
      _showBanner('URL Server harus diawali https:// atau http://',
          isError: true);
      return;
    }
    if (agentKey.isEmpty) {
      _showBanner('Masukkan Agent Key toko (AGT_...) dari Dashboard Ngeprint.',
          isError: true);
      return;
    }

    setState(() => _saving = true);
    try {
      await _channel.invokeMethod('saveConfig', {
        'serverUrl': serverUrl,
        'agentKey': agentKey,
        'enabled': _enabled,
        'filterAllRp': _filterAllRp,
      });
      _showBanner('Konfigurasi disimpan. Listener siap memantau notifikasi QRIS.');
    } catch (e) {
      _showBanner('Gagal menyimpan: $e', isError: true);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _toggleEnabled(bool value) async {
    setState(() => _enabled = value);
    await _channel.invokeMethod('saveConfig', {
      'serverUrl': _serverUrlCtrl.text.trim(),
      'agentKey': _agentKeyCtrl.text.trim(),
      'enabled': value,
      'filterAllRp': _filterAllRp,
    });
  }

  Future<void> _toggleFilterAllRp(bool value) async {
    setState(() => _filterAllRp = value);
    await _channel.invokeMethod('saveConfig', {
      'serverUrl': _serverUrlCtrl.text.trim(),
      'agentKey': _agentKeyCtrl.text.trim(),
      'enabled': _enabled,
      'filterAllRp': value,
    });
  }

  Future<void> _openNotificationSettings() async {
    await _channel.invokeMethod('openNotificationAccessSettings');
  }

  Future<void> _openAppInfoSettings() async {
    await _channel.invokeMethod('openAppInfoSettings');
  }

  Future<void> _openBatterySettings() async {
    await _channel.invokeMethod('openBatterySettings');
  }

  Future<void> _requestRebind() async {
    if (_rebindBusy) return;
    setState(() => _rebindBusy = true);
    try {
      await _channel.invokeMethod('requestRebind');
      await Future.delayed(const Duration(milliseconds: 900));
      await _refreshStatusAndLogs();
      if (!mounted) return;
      _showBanner(
        _isServiceConnected
            ? 'Service notifikasi berhasil tersambung ulang.'
            : 'Permintaan sambung ulang dikirim. Jika masih terputus, matikan lalu aktifkan kembali Izin Notifikasi.',
        isError: !_isServiceConnected,
      );
    } catch (e) {
      _showBanner('Gagal menyambungkan ulang: $e', isError: true);
    } finally {
      if (mounted) setState(() => _rebindBusy = false);
    }
  }

  Future<void> _sendTestWebhook() async {
    await _saveConfig();
    if (_statusIsError) return;

    setState(() => _testing = true);
    try {
      final amount = _testAmountCtrl.text.replaceAll(RegExp(r'[^0-9]'), '');
      final res = await _channel.invokeMapMethod<String, dynamic>(
            'sendTestWebhook',
            {'amount': amount.isEmpty ? '1537' : amount},
          ) ??
          {};

      final ok = res['ok'] == true;
      final matched = res['matched'] == true;
      final msg = (res['message'] as String?) ?? 'Selesai';

      _showBanner(
        matched
            ? 'Berhasil cocok! $msg'
            : (ok ? 'Server merespons: $msg' : msg),
        isError: !ok,
      );
      await _refreshStatusAndLogs();
    } catch (e) {
      _showBanner('Gagal kirim uji coba: $e', isError: true);
    } finally {
      if (mounted) setState(() => _testing = false);
    }
  }

  Future<void> _clearLogs() async {
    await _channel.invokeMethod('clearLogs');
    await _refreshStatusAndLogs();
  }

  String _friendlyAppName(String pkg) {
    final p = pkg.trim().toLowerCase();
    if (p == 'com.gojek.gobiz.test') return 'Uji Coba Sistem';
    if (p == 'com.gojek.gobiz' || p == 'com.gojek.merchant') return 'GoBiz';
    if (p == 'com.gopay.merchant') return 'GoPay Merchant';
    if (p == 'com.gojek.gopay' || p == 'com.gojek.app') return 'GoPay / Gojek';
    if (p == 'id.dana.merchant' || p == 'id.dana.bisnis') return 'DANA Bisnis';
    if (p == 'id.dana') return 'DANA';
    if (p == 'com.ovo.merchant') return 'OVO Merchant';
    if (p == 'ovo.id') return 'OVO';
    if (p == 'com.bca.merchant' || p == 'id.co.bca.merchant') {
      return 'Merchant BCA';
    }
    if (p.startsWith('com.bca')) return 'BCA Mobile / myBCA';
    if (p == 'id.co.bri.merchant') return 'BRI Merchant';
    if (p == 'id.co.bri.brimo') return 'BRImo';
    if (p == 'id.co.bankmandiri.livinmerchant') return 'Livin\' Merchant';
    if (p == 'id.bmri.livin' || p == 'com.bankmandiri.mandirionline') {
      return 'Livin\' Mandiri';
    }
    if (p == 'id.bni.wondr' || p == 'com.bni.mobile') return 'BNI Mobile';
    if (p == 'com.shopeepay.merchant' || p == 'com.shopee.id') {
      return 'ShopeePay';
    }
    if (p == 'id.co.bankbkemobile.digitalbank') return 'SeaBank';
    if (p == 'com.jago.digitalbanking') return 'Bank Jago';
    if (p == 'id.co.bankneo.neobank') return 'Neobank';
    if (p == 'id.co.bsi.bsimobile') return 'BSI Mobile';
    if (p == 'id.flip') return 'Flip';
    if (p == 'com.moka.pos') return 'Moka POS';
    if (p == 'id.kasirpintar.app') return 'Kasir Pintar';
    if (p == 'com.majoo.pos') return 'Majoo';
    if (p == 'com.linkaja.merchant' || p == 'com.telkom.mwallet') {
      return 'LinkAja';
    }
    return pkg.isEmpty ? 'Aplikasi Lain' : pkg;
  }

  String _formatRp(int amount) {
    final s = amount.toString();
    final buf = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      final revIdx = s.length - i;
      if (i > 0 && revIdx % 3 == 0) {
        buf.write('.');
      }
      buf.write(s[i]);
    }
    return 'Rp $buf';
  }

  @override
  Widget build(BuildContext context) {
    final hasConfig = _agentKeyCtrl.text.trim().isNotEmpty &&
        _serverUrlCtrl.text.trim().isNotEmpty;
    final isReady =
        _hasPermission && _isServiceConnected && _enabled && hasConfig;
    final matchedCount = _logs.where((e) => e['matched'] == true).length;

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: Row(
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(
                color: NgeprintPalette.ink,
                borderRadius: BorderRadius.circular(10),
              ),
              alignment: Alignment.center,
              child: const Text(
                'N',
                style: TextStyle(
                  color: NgeprintPalette.surface,
                  fontWeight: FontWeight.w700,
                  fontSize: 17,
                ),
              ),
            ),
            const SizedBox(width: 11),
            const Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Ngeprint Listener',
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -0.3,
                    ),
                  ),
                  Text(
                    'Otomatisasi QRIS v1.2.1 • by Gellona Teknologi',
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11,
                      color: NgeprintPalette.muted,
                      fontWeight: FontWeight.w400,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: () => _refreshStatusAndLogs(reloadConfig: true),
            tooltip: 'Muat ulang',
            icon: const Icon(Icons.refresh_rounded, size: 20),
          ),
          const SizedBox(width: 6),
        ],
      ),
      body: RefreshIndicator(
        color: NgeprintPalette.accent,
        backgroundColor: NgeprintPalette.surface,
        onRefresh: () => _refreshStatusAndLogs(reloadConfig: true),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 36),
          children: [
            if (_statusMessage != null) ...[
              _FeedbackBanner(
                message: _statusMessage!,
                isError: _statusIsError,
                onDismiss: () => setState(() => _statusMessage = null),
              ),
              const SizedBox(height: 12),
            ],

            // HERO STATUS CARD
            _buildHeroStatusCard(
              isReady: isReady,
              hasConfig: hasConfig,
              matchedCount: matchedCount,
            ),

            const SizedBox(height: 14),

            // SEGMENTED 2-TAB NAV
            _buildSegmentedTabs(),

            const SizedBox(height: 14),

            if (_tabIndex == 0)
              _buildMonitorTab()
            else
              _buildSettingsTab(hasConfig: hasConfig),
          ],
        ),
      ),
    );
  }

  Widget _buildHeroStatusCard({
    required bool isReady,
    required bool hasConfig,
    required int matchedCount,
  }) {
    final bgColor = isReady ? NgeprintPalette.ink : NgeprintPalette.surface;
    final fgPrimary = isReady ? NgeprintPalette.surface : NgeprintPalette.ink;
    final fgSecondary =
        isReady ? const Color(0xFFB9B0A4) : NgeprintPalette.muted;
    final tileBg =
        isReady ? const Color(0x14FFFFFF) : NgeprintPalette.surfaceSubtle;

    final String headline;
    final String subtitle;
    final Color dotColor;

    if (isReady) {
      headline = 'Siap Memantau QRIS';
      subtitle = 'Otomatis mendeteksi notifikasi bayar dengan auto-retry 3×';
      dotColor = const Color(0xFF4ADE80);
    } else if (!_hasPermission) {
      headline = 'Izin Notifikasi Belum Aktif';
      subtitle = 'Aktifkan akses notifikasi agar listener dapat berjalan';
      dotColor = NgeprintPalette.accent;
    } else if (!_isServiceConnected) {
      headline = 'Service Terputus oleh Sistem';
      subtitle = 'Tekan Sambungkan Ulang untuk mengaktifkan listener lagi';
      dotColor = NgeprintPalette.warning;
    } else if (!_enabled) {
      headline = 'Listener Dijeda Sementara';
      subtitle = 'Geser tombol di kanan untuk mengaktifkan kembali pemantauan';
      dotColor = NgeprintPalette.warning;
    } else {
      headline = 'Lengkapi Konfigurasi Toko';
      subtitle = 'Isi URL Server & Agent Key atau klik tautan 1-Klik di Dashboard';
      dotColor = NgeprintPalette.warning;
    }

    return AnimatedContainer(
      duration: const Duration(milliseconds: 220),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: isReady ? NgeprintPalette.ink : NgeprintPalette.border,
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A1F1B16),
            blurRadius: 14,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _PulseDot(color: dotColor, animate: isReady),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      headline,
                      style: TextStyle(
                        fontSize: 15.5,
                        fontWeight: FontWeight.w700,
                        letterSpacing: -0.2,
                        color: fgPrimary,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      style: TextStyle(
                        fontSize: 12,
                        height: 1.35,
                        color: fgSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Switch(
                value: _enabled,
                onChanged: _toggleEnabled,
                activeThumbColor:
                    isReady ? NgeprintPalette.ink : NgeprintPalette.surface,
                activeTrackColor:
                    isReady ? const Color(0xFF4ADE80) : NgeprintPalette.ink,
                inactiveThumbColor: NgeprintPalette.muted,
                inactiveTrackColor: isReady
                    ? const Color(0x22FFFFFF)
                    : NgeprintPalette.surfaceSubtle,
              ),
            ],
          ),

          if (!isReady) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                _StepPill(
                  label: '1. Izin',
                  done: _hasPermission,
                ),
                const SizedBox(width: 6),
                _StepPill(
                  label: '2. Toko',
                  done: hasConfig,
                ),
                const SizedBox(width: 6),
                _StepPill(
                  label: '3. Service',
                  done: _isServiceConnected,
                ),
              ],
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: !_hasPermission
                  ? FilledButton.icon(
                      onPressed: _openNotificationSettings,
                      style: FilledButton.styleFrom(
                        backgroundColor: NgeprintPalette.accent,
                        foregroundColor: Colors.white,
                        elevation: 0,
                        padding: const EdgeInsets.symmetric(vertical: 11),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(11),
                        ),
                      ),
                      icon: const Icon(Icons.notifications_active_outlined,
                          size: 16),
                      label: const Text(
                        'Aktifkan Izin Notifikasi',
                        style: TextStyle(
                            fontSize: 13, fontWeight: FontWeight.w600),
                      ),
                    )
                  : (!_isServiceConnected
                      ? FilledButton.icon(
                          onPressed: _rebindBusy ? null : _requestRebind,
                          style: FilledButton.styleFrom(
                            backgroundColor: NgeprintPalette.accent,
                            foregroundColor: Colors.white,
                            elevation: 0,
                            padding: const EdgeInsets.symmetric(vertical: 11),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(11),
                            ),
                          ),
                          icon: const Icon(Icons.sync_problem_rounded, size: 16),
                          label: Text(
                            _rebindBusy
                                ? 'Menyambungkan Ulang...'
                                : 'Sambungkan Ulang Service',
                            style: const TextStyle(
                                fontSize: 13, fontWeight: FontWeight.w600),
                          ),
                        )
                      : (!hasConfig
                          ? OutlinedButton.icon(
                              onPressed: () => setState(() {
                                _tabUserSelected = true;
                                _tabIndex = 1;
                              }),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: NgeprintPalette.ink,
                                side: const BorderSide(
                                    color: NgeprintPalette.border),
                                padding:
                                    const EdgeInsets.symmetric(vertical: 11),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(11),
                                ),
                              ),
                              icon: const Icon(Icons.tune_rounded, size: 16),
                              label: const Text(
                                'Isi URL Server & Agent Key',
                                style: TextStyle(
                                    fontSize: 13, fontWeight: FontWeight.w600),
                              ),
                            )
                          : const SizedBox.shrink())),
            ),
          ],

          const SizedBox(height: 12),

          // 3-COLUMN LIVE TELEMETRY STRIP
          Row(
            children: [
              Expanded(
                child: _TelemetryTile(
                  label: 'Lunas Otomatis',
                  value: '$matchedCount',
                  bgColor: tileBg,
                  labelColor: fgSecondary,
                  valueColor: isReady
                      ? const Color(0xFF4ADE80)
                      : NgeprintPalette.success,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _TelemetryTile(
                  label: 'Terpantau',
                  value: '${_logs.length}',
                  bgColor: tileBg,
                  labelColor: fgSecondary,
                  valueColor: fgPrimary,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: _TelemetryTile(
                  label: 'Service',
                  value: _isServiceConnected ? 'Bound' : 'Terputus',
                  bgColor: tileBg,
                  labelColor: fgSecondary,
                  valueColor: _isServiceConnected
                      ? (isReady
                          ? const Color(0xFF4ADE80)
                          : NgeprintPalette.success)
                      : NgeprintPalette.warning,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildSegmentedTabs() {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: NgeprintPalette.surfaceSubtle,
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: NgeprintPalette.border),
      ),
      child: Row(
        children: [
          Expanded(
            child: _SegmentButton(
              icon: Icons.receipt_long_rounded,
              label: 'Pantau',
              badgeCount: _logs.isNotEmpty ? _logs.length : null,
              selected: _tabIndex == 0,
              onTap: () => setState(() {
                _tabUserSelected = true;
                _tabIndex = 0;
              }),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: _SegmentButton(
              icon: Icons.settings_outlined,
              label: 'Pengaturan',
              selected: _tabIndex == 1,
              onTap: () => setState(() {
                _tabUserSelected = true;
                _tabIndex = 1;
              }),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMonitorTab() {
    return _SectionCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Riwayat Notifikasi QRIS',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: NgeprintPalette.ink,
                      ),
                    ),
                    SizedBox(height: 2),
                    Text(
                      'Tarik layar ke bawah atau tunggu 15 dtk untuk pembaruan otomatis',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: NgeprintPalette.muted,
                      ),
                    ),
                  ],
                ),
              ),
              if (_logs.isNotEmpty)
                TextButton.icon(
                  onPressed: _clearLogs,
                  style: TextButton.styleFrom(
                    foregroundColor: NgeprintPalette.muted,
                    visualDensity: VisualDensity.compact,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                  ),
                  icon: const Icon(Icons.delete_outline_rounded, size: 16),
                  label: const Text('Bersihkan', style: TextStyle(fontSize: 12)),
                ),
            ],
          ),
          const SizedBox(height: 12),
          if (_logs.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 16),
              decoration: BoxDecoration(
                color: NgeprintPalette.bg,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: NgeprintPalette.border),
              ),
              child: Column(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: NgeprintPalette.surfaceSubtle,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Icon(
                      Icons.notifications_none_rounded,
                      size: 22,
                      color: NgeprintPalette.muted,
                    ),
                  ),
                  const SizedBox(height: 10),
                  const Text(
                    'Belum ada notifikasi yang diteruskan',
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                      color: NgeprintPalette.ink,
                    ),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'Notifikasi pembayaran dari GoBiz, GoPay Merchant, DANA Bisnis, atau bank akan otomatis muncul di sini.',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 12,
                      height: 1.4,
                      color: NgeprintPalette.muted,
                    ),
                  ),
                  const SizedBox(height: 14),
                  OutlinedButton.icon(
                    onPressed: () => setState(() {
                      _tabUserSelected = true;
                      _tabIndex = 1;
                    }),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: NgeprintPalette.ink,
                      side: const BorderSide(color: NgeprintPalette.border),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    icon: const Icon(Icons.bolt_rounded, size: 16),
                    label: const Text(
                      'Uji Koneksi Webhook',
                      style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500),
                    ),
                  ),
                ],
              ),
            )
          else
            ListView.separated(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: _logs.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, index) {
                final item = _logs[index];
                final matched = item['matched'] == true;
                final httpCode = (item['httpCode'] as num?)?.toInt() ?? 0;
                final ok = httpCode >= 200 && httpCode < 300;
                final jobCode = (item['jobCode'] as String?) ?? '';
                final amount = (item['amount'] as num?)?.toInt() ?? 0;
                final appName =
                    _friendlyAppName((item['pkg'] as String?) ?? '');

                final Color badgeBg;
                final Color badgeFg;
                final IconData statusIcon;
                if (matched) {
                  badgeBg = NgeprintPalette.successBg;
                  badgeFg = NgeprintPalette.success;
                  statusIcon = Icons.check_circle_rounded;
                } else if (ok) {
                  badgeBg = NgeprintPalette.surfaceSubtle;
                  badgeFg = NgeprintPalette.ink;
                  statusIcon = Icons.mark_email_read_outlined;
                } else {
                  badgeBg = const Color(0xFFFEF2F2);
                  badgeFg = NgeprintPalette.accent;
                  statusIcon = Icons.error_outline_rounded;
                }

                return Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: NgeprintPalette.bg,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: matched
                          ? const Color(0xFFBBF7D0)
                          : NgeprintPalette.border,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 30,
                            height: 30,
                            decoration: BoxDecoration(
                              color: badgeBg,
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Icon(statusIcon, size: 16, color: badgeFg),
                          ),
                          const SizedBox(width: 9),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  appName,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                    color: NgeprintPalette.ink,
                                  ),
                                ),
                                Text(
                                  (item['time'] as String?) ?? '--:--',
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontFamily: 'monospace',
                                    color: NgeprintPalette.muted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          if (amount > 0) ...[
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 8, vertical: 3),
                              decoration: BoxDecoration(
                                color: NgeprintPalette.surface,
                                borderRadius: BorderRadius.circular(7),
                                border:
                                    Border.all(color: NgeprintPalette.border),
                              ),
                              child: Text(
                                _formatRp(amount),
                                style: const TextStyle(
                                  fontSize: 11,
                                  fontFamily: 'monospace',
                                  fontWeight: FontWeight.w700,
                                  color: NgeprintPalette.ink,
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                          ],
                          Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: badgeBg,
                              borderRadius: BorderRadius.circular(99),
                            ),
                            child: Text(
                              matched
                                  ? 'LUNAS${jobCode.isNotEmpty ? ' · $jobCode' : ''}'
                                  : (ok ? 'HTTP $httpCode' : 'GAGAL'),
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                color: badgeFg,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        (item['snippet'] as String?) ?? '',
                        style: const TextStyle(
                          fontSize: 12.5,
                          color: NgeprintPalette.ink,
                          height: 1.35,
                        ),
                      ),
                      if (((item['detail'] as String?) ?? '').isNotEmpty) ...[
                        const SizedBox(height: 3),
                        Text(
                          (item['detail'] as String?) ?? '',
                          style: const TextStyle(
                            fontSize: 11.5,
                            color: NgeprintPalette.muted,
                            height: 1.35,
                          ),
                        ),
                      ],
                    ],
                  ),
                );
              },
            ),
        ],
      ),
    );
  }

  Widget _buildSettingsTab({required bool hasConfig}) {
    return Column(
      children: [
        // 1. KONFIGURASI TOKO
        _SectionCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Konfigurasi Toko',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: NgeprintPalette.ink,
                ),
              ),
              const SizedBox(height: 3),
              const Text(
                'Salin URL Server & Agent Key dari Dashboard → Tarif & Printer, atau tekan tombol 1-Klik Pasangkan di HP.',
                style: TextStyle(
                  fontSize: 12,
                  height: 1.4,
                  color: NgeprintPalette.muted,
                ),
              ),
              const SizedBox(height: 14),
              const _FieldLabel('URL Server Ngeprint'),
              const SizedBox(height: 6),
              TextField(
                controller: _serverUrlCtrl,
                keyboardType: TextInputType.url,
                style: const TextStyle(fontSize: 13.5),
                decoration:
                    _inputDecoration('https://ngeprint.gellona.web.id'),
              ),
              const SizedBox(height: 12),
              const _FieldLabel('Agent Key Toko (AGT_...)'),
              const SizedBox(height: 6),
              TextField(
                controller: _agentKeyCtrl,
                obscureText: _obscureAgentKey,
                style: const TextStyle(
                  fontSize: 13.5,
                  fontFamily: 'monospace',
                ),
                decoration: _inputDecoration('AGT_xxxxxxxxxxxx').copyWith(
                  suffixIcon: IconButton(
                    onPressed: () =>
                        setState(() => _obscureAgentKey = !_obscureAgentKey),
                    tooltip: _obscureAgentKey ? 'Tampilkan' : 'Sembunyikan',
                    icon: Icon(
                      _obscureAgentKey
                          ? Icons.visibility_outlined
                          : Icons.visibility_off_outlined,
                      size: 18,
                      color: NgeprintPalette.muted,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: NgeprintPalette.bg,
                  borderRadius: BorderRadius.circular(11),
                  border: Border.all(color: NgeprintPalette.border),
                ),
                child: Row(
                  children: [
                    const Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Deteksi semua notifikasi berisi "Rp"',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: NgeprintPalette.ink,
                            ),
                          ),
                          SizedBox(height: 2),
                          Text(
                            'Aktifkan agar semua bank, SeaBank, Jago & e-wallet ikut terpantau.',
                            style: TextStyle(
                              fontSize: 11.5,
                              color: NgeprintPalette.muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    Switch(
                      value: _filterAllRp,
                      onChanged: _toggleFilterAllRp,
                      activeThumbColor: NgeprintPalette.surface,
                      activeTrackColor: NgeprintPalette.ink,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _saving ? null : _saveConfig,
                  style: FilledButton.styleFrom(
                    backgroundColor: NgeprintPalette.ink,
                    foregroundColor: NgeprintPalette.surface,
                    elevation: 0,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(11),
                    ),
                  ),
                  child: Text(
                    _saving ? 'Menyimpan...' : 'Simpan Konfigurasi',
                    style: const TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),

        const SizedBox(height: 12),

        // 2. UJI KONEKSI WEBHOOK
        _SectionCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Uji Koneksi ke Server',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: NgeprintPalette.ink,
                ),
              ),
              const SizedBox(height: 3),
              const Text(
                'Masukkan nominal pesanan pending (termasuk 2 digit kode unik) untuk mencoba konfirmasi otomatis.',
                style: TextStyle(
                  fontSize: 12,
                  height: 1.4,
                  color: NgeprintPalette.muted,
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: _quickTestAmounts.map((amt) {
                  final active = _testAmountCtrl.text.trim() == amt;
                  return InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () => setState(() => _testAmountCtrl.text = amt),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 10, vertical: 6),
                      decoration: BoxDecoration(
                        color: active
                            ? NgeprintPalette.ink
                            : NgeprintPalette.surfaceSubtle,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(
                          color: active
                              ? NgeprintPalette.ink
                              : NgeprintPalette.border,
                        ),
                      ),
                      child: Text(
                        _formatRp(int.parse(amt)),
                        style: TextStyle(
                          fontSize: 11.5,
                          fontFamily: 'monospace',
                          fontWeight: FontWeight.w600,
                          color: active
                              ? NgeprintPalette.surface
                              : NgeprintPalette.ink,
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _testAmountCtrl,
                      keyboardType: TextInputType.number,
                      onChanged: (_) => setState(() {}),
                      style: const TextStyle(
                        fontSize: 14,
                        fontFamily: 'monospace',
                      ),
                      decoration: _inputDecoration('1537', prefixText: 'Rp '),
                    ),
                  ),
                  const SizedBox(width: 10),
                  FilledButton(
                    onPressed: (_testing || !hasConfig) ? null : _sendTestWebhook,
                    style: FilledButton.styleFrom(
                      backgroundColor: NgeprintPalette.accent,
                      foregroundColor: Colors.white,
                      elevation: 0,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 18, vertical: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(11),
                      ),
                    ),
                    child: Text(
                      _testing ? 'Mengirim...' : 'Uji Kirim',
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),

        const SizedBox(height: 12),

        // 3. IZIN & SISTEM ANDROID
        _SectionCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'Izin & Sistem Android',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: NgeprintPalette.ink,
                ),
              ),
              const SizedBox(height: 3),
              const Text(
                'Pastikan izin notifikasi aktif dan hemat baterai dimatikan agar HP kasir tidak memutus service di latar belakang.',
                style: TextStyle(
                  fontSize: 12,
                  height: 1.4,
                  color: NgeprintPalette.muted,
                ),
              ),
              const SizedBox(height: 12),
              _SystemTile(
                icon: Icons.notifications_active_outlined,
                title: 'Izin Akses Notifikasi',
                subtitle: _hasPermission
                    ? 'Sudah aktif di Setelan Android'
                    : 'Wajib diaktifkan agar QRIS terbaca',
                badgeLabel: _hasPermission ? 'Aktif' : 'Belum',
                badgeOk: _hasPermission,
                onTap: _openNotificationSettings,
              ),
              const SizedBox(height: 8),
              _SystemTile(
                icon: Icons.sync_rounded,
                title: 'Sambungkan Ulang Service',
                subtitle: _isServiceConnected
                    ? 'Service listener sedang terikat aktif'
                    : 'Klik untuk meminta rebind ke sistem Android',
                badgeLabel: _rebindBusy
                    ? '...'
                    : (_isServiceConnected ? 'Bound' : 'Rebind'),
                badgeOk: _isServiceConnected,
                onTap: _rebindBusy ? () {} : _requestRebind,
              ),
              const SizedBox(height: 8),
              _SystemTile(
                icon: Icons.battery_saver_outlined,
                title: 'Matikan Hemat Baterai',
                subtitle: 'Pilih Tanpa Pembatasan / Unoptimized',
                onTap: _openBatterySettings,
              ),
              const SizedBox(height: 8),
              _SystemTile(
                icon: Icons.tune_rounded,
                title: 'Info Aplikasi (Setelan Terbatas)',
                subtitle:
                    'Untuk Android 13+: buka menu ⋮ lalu "Izinkan setelan terbatas"',
                onTap: _openAppInfoSettings,
              ),
            ],
          ),
        ),
      ],
    );
  }

  InputDecoration _inputDecoration(String hint, {String? prefixText}) {
    return InputDecoration(
      hintText: hint,
      prefixText: prefixText,
      hintStyle: const TextStyle(color: Color(0xFFA39B8F)),
      filled: true,
      fillColor: NgeprintPalette.bg,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(11),
        borderSide: const BorderSide(color: NgeprintPalette.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(11),
        borderSide: const BorderSide(color: NgeprintPalette.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(11),
        borderSide: const BorderSide(color: NgeprintPalette.ink, width: 1.4),
      ),
    );
  }
}

class _PulseDot extends StatefulWidget {
  final Color color;
  final bool animate;
  const _PulseDot({required this.color, required this.animate});

  @override
  State<_PulseDot> createState() => _PulseDotState();
}

class _PulseDotState extends State<_PulseDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    );
    if (widget.animate) {
      _controller.repeat(reverse: true);
    }
  }

  @override
  void didUpdateWidget(covariant _PulseDot oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.animate && !_controller.isAnimating) {
      _controller.repeat(reverse: true);
    } else if (!widget.animate && _controller.isAnimating) {
      _controller.stop();
      _controller.value = 0;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, _) {
        final glowAlpha = widget.animate ? (0.35 - 0.25 * _controller.value) : 0.18;
        final scale = widget.animate ? (1.0 + 0.35 * _controller.value) : 1.0;
        return SizedBox(
          width: 22,
          height: 22,
          child: Stack(
            alignment: Alignment.center,
            children: [
              Transform.scale(
                scale: scale,
                child: Container(
                  width: 14,
                  height: 14,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: widget.color.withValues(alpha: glowAlpha),
                  ),
                ),
              ),
              Container(
                width: 9,
                height: 9,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: widget.color,
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _TelemetryTile extends StatelessWidget {
  final String label;
  final String value;
  final Color bgColor;
  final Color labelColor;
  final Color valueColor;

  const _TelemetryTile({
    required this.label,
    required this.value,
    required this.bgColor,
    required this.labelColor,
    required this.valueColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(11),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: 10.5, color: labelColor),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontSize: 13.5,
              fontFamily: 'monospace',
              fontWeight: FontWeight.w700,
              color: valueColor,
            ),
          ),
        ],
      ),
    );
  }
}

class _StepPill extends StatelessWidget {
  final String label;
  final bool done;
  const _StepPill({required this.label, required this.done});

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        decoration: BoxDecoration(
          color: done ? NgeprintPalette.successBg : NgeprintPalette.surfaceSubtle,
          borderRadius: BorderRadius.circular(9),
          border: Border.all(
            color: done ? const Color(0xFFBBF7D0) : NgeprintPalette.border,
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              done ? Icons.check_circle_rounded : Icons.radio_button_unchecked,
              size: 13,
              color: done ? NgeprintPalette.success : NgeprintPalette.muted,
            ),
            const SizedBox(width: 4),
            Flexible(
              child: Text(
                label,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: done ? NgeprintPalette.success : NgeprintPalette.muted,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SegmentButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final int? badgeCount;
  final bool selected;
  final VoidCallback onTap;

  const _SegmentButton({
    required this.icon,
    required this.label,
    this.badgeCount,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 160),
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
        decoration: BoxDecoration(
          color: selected ? NgeprintPalette.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(10),
          boxShadow: selected
              ? const [
                  BoxShadow(
                    color: Color(0x0D1F1B16),
                    blurRadius: 6,
                    offset: Offset(0, 2),
                  ),
                ]
              : null,
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              icon,
              size: 16,
              color: selected ? NgeprintPalette.ink : NgeprintPalette.muted,
            ),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                fontSize: 13,
                fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                color: selected ? NgeprintPalette.ink : NgeprintPalette.muted,
              ),
            ),
            if (badgeCount != null) ...[
              const SizedBox(width: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                decoration: BoxDecoration(
                  color: selected
                      ? NgeprintPalette.ink
                      : NgeprintPalette.surface,
                  borderRadius: BorderRadius.circular(99),
                ),
                child: Text(
                  '$badgeCount',
                  style: TextStyle(
                    fontSize: 10,
                    fontFamily: 'monospace',
                    fontWeight: FontWeight.w700,
                    color: selected
                        ? NgeprintPalette.surface
                        : NgeprintPalette.muted,
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _SystemTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final String? badgeLabel;
  final bool badgeOk;
  final VoidCallback onTap;

  const _SystemTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    this.badgeLabel,
    this.badgeOk = false,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(
          color: NgeprintPalette.bg,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: NgeprintPalette.border),
        ),
        child: Row(
          children: [
            Container(
              width: 34,
              height: 34,
              decoration: BoxDecoration(
                color: NgeprintPalette.surfaceSubtle,
                borderRadius: BorderRadius.circular(9),
              ),
              child: Icon(icon, size: 18, color: NgeprintPalette.ink),
            ),
            const SizedBox(width: 11),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: NgeprintPalette.ink,
                    ),
                  ),
                  const SizedBox(height: 1),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: NgeprintPalette.muted,
                    ),
                  ),
                ],
              ),
            ),
            if (badgeLabel != null) ...[
              const SizedBox(width: 8),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: badgeOk
                      ? NgeprintPalette.successBg
                      : NgeprintPalette.warningBg,
                  borderRadius: BorderRadius.circular(99),
                ),
                child: Text(
                  badgeLabel!,
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: FontWeight.w700,
                    color: badgeOk
                        ? NgeprintPalette.success
                        : NgeprintPalette.warning,
                  ),
                ),
              ),
            ],
            const SizedBox(width: 4),
            const Icon(
              Icons.chevron_right_rounded,
              size: 18,
              color: NgeprintPalette.muted,
            ),
          ],
        ),
      ),
    );
  }
}

class _FeedbackBanner extends StatelessWidget {
  final String message;
  final bool isError;
  final VoidCallback onDismiss;

  const _FeedbackBanner({
    required this.message,
    required this.isError,
    required this.onDismiss,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 10, 6, 10),
      decoration: BoxDecoration(
        color: isError ? const Color(0xFFFEF2F2) : NgeprintPalette.successBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color:
              isError ? const Color(0xFFFECACA) : const Color(0xFFBBF7D0),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(
              isError
                  ? Icons.error_outline_rounded
                  : Icons.check_circle_outline_rounded,
              size: 18,
              color:
                  isError ? NgeprintPalette.accent : NgeprintPalette.success,
            ),
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                fontSize: 12.5,
                height: 1.35,
                color: isError
                    ? const Color(0xFF991B1B)
                    : const Color(0xFF166534),
              ),
            ),
          ),
          IconButton(
            onPressed: onDismiss,
            visualDensity: VisualDensity.compact,
            icon: Icon(
              Icons.close_rounded,
              size: 16,
              color: isError
                  ? const Color(0xFF991B1B)
                  : const Color(0xFF166534),
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  final Widget child;
  const _SectionCard({required this.child});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: NgeprintPalette.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: NgeprintPalette.border),
      ),
      child: child,
    );
  }
}

class _FieldLabel extends StatelessWidget {
  final String text;
  const _FieldLabel(this.text);

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: const TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: NgeprintPalette.ink,
      ),
    );
  }
}
