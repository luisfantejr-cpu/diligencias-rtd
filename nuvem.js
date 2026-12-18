/* Diligências RTD · ligação com o servidor (Supabase): login com 2FA, sincronização, tempo real.
   Sem config.js preenchido, nada aqui é usado e o app funciona só no aparelho. */
(() => {
const C = window.RTD_CFG || {};
const SBJS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
const N = { ativo: !!(C.supabaseUrl && C.supabaseKey), sb: null, perfil: null, hashes: {} };
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loadJS = src => new Promise((res, rej) => { if (window.supabase && window.supabase.createClient) return res(); const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => rej(new Error('Sem internet para carregar o login.')); document.head.appendChild(el); });
const MSG = {
  'Invalid login credentials': 'E-mail ou senha incorretos.',
  'Email not confirmed': 'Confirme o e-mail antes de entrar (veja sua caixa de entrada).',
  'User already registered': 'Este e-mail já tem cadastro. Use "Entrar".',
  'Invalid TOTP code entered': 'Código inválido ou vencido. Confira a hora do celular e tente de novo.',
  'Password should be at least 6 characters.': 'A senha deve ter pelo menos 8 caracteres.'
};
const pt = e => { const m = (e && (e.message || e.msg)) || String(e); for (const k in MSG) if (m.includes(k)) return MSG[k]; if (/totp|code/i.test(m)) return MSG['Invalid TOTP code entered']; if (/fetch|network/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet.'; return m; };

N.init = async () => {
  if (!N.ativo) return false;
  await loadJS(SBJS);
  N.sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, storageKey: 'rtd-auth', autoRefreshToken: true } });
  return true;
};

/* ---------------- login + 2FA ---------------- */
const HORAS = 12;
const marca2fa = () => { try { localStorage.setItem('rtd-2fa-em', String(Date.now())); } catch (e) {} };
N.telaAuth = (box, opt = {}) => new Promise(resolve => {
  const sb = N.sb, cargos = opt.cargos || ['Oficial', 'Oficial substituto(a)', 'Escrevente autorizado(a)', 'Auxiliar'];
  let recuperando = false;
  const msg = (t, ok) => { const el = box.querySelector('#au_msg'); if (el) { el.textContent = t || ''; el.style.color = ok ? 'var(--ok)' : 'var(--bad)'; } };
  const busy = (f, b) => { const btn = f.querySelector('button[type=submit]'); if (btn) { btn.disabled = b; btn.dataset.t = btn.dataset.t || btn.textContent; btn.textContent = b ? 'Aguarde...' : btn.dataset.t; } };
  const tela = (html, onsub) => {
    box.innerHTML = html + '<p id="au_msg" class="note" role="alert" style="margin-top:10px;font-weight:600"></p>';
    const f = box.querySelector('form');
    if (f && onsub) f.onsubmit = async e => { e.preventDefault(); msg(''); busy(f, true); try { await onsub(f); } catch (err) { msg(pt(err)); } busy(f, false); };
    box.querySelectorAll('[data-go]').forEach(a => a.onclick = e => { e.preventDefault(); ({ login: tLogin, cadastro: tCadastro, senha: tEsqueci, sair: async () => { await sb.auth.signOut(); tLogin(); } })[a.dataset.go](); });
    const first = box.querySelector('input'); if (first) setTimeout(() => first.focus(), 80);
  };
  const v = (f, n) => f.querySelector('[name=' + n + ']').value.trim();

  function tLogin() {
    tela('<h2>Entrar</h2><p class="note">Acesso com e-mail, senha e código do aplicativo autenticador (2 fatores).</p>' +
      '<form class="g" autocomplete="on"><label class="full">E-mail<input name="email" type="email" autocomplete="username" required></label>' +
      '<label class="full">Senha<input name="senha" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn p full" type="submit">Entrar</button></form>' +
      '<div class="row" style="justify-content:space-between;margin-top:10px"><a href="#" data-go="cadastro">Primeiro acesso: criar conta</a><a href="#" data-go="senha">Esqueci a senha</a></div>',
      async f => { const { error } = await sb.auth.signInWithPassword({ email: v(f, 'email'), password: f.querySelector('[name=senha]').value }); if (error) throw error; await passo(); });
  }
  function tCadastro() {
    tela('<h2>Criar conta</h2><p class="note">Use seus dados reais: eles aparecem no registro de cada ato e nas certidões. O primeiro cadastro vira gestor; os demais aguardam o gestor liberar.</p>' +
      '<form class="g" autocomplete="on"><label class="full">Nome completo<input name="nome" required autocomplete="name"></label>' +
      '<label>CPF<input name="cpf" inputmode="numeric" required></label>' +
      '<label>Cargo<select name="cargo">' + cargos.map(c => '<option' + (c === 'Escrevente autorizado(a)' ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>' +
      '<label class="full">E-mail<input name="email" type="email" autocomplete="username" required></label>' +
      '<label>Senha (mín. 8)<input name="senha" type="password" autocomplete="new-password" minlength="8" required></label>' +
      '<label>Repita a senha<input name="senha2" type="password" autocomplete="new-password" required></label>' +
      '<button class="btn p full" type="submit">Criar conta</button></form><p style="margin-top:10px"><a href="#" data-go="login">Já tenho conta</a></p>',
      async f => {
        const nome = v(f, 'nome'), cpf = v(f, 'cpf').replace(/\D/g, ''), s1 = f.querySelector('[name=senha]').value;
        if (nome.split(/\s+/).length < 2) throw new Error('Informe o nome completo.');
        if (cpf.length !== 11) throw new Error('CPF deve ter 11 números.');
        if (s1.length < 8) throw new Error('A senha deve ter pelo menos 8 caracteres.');
        if (s1 !== f.querySelector('[name=senha2]').value) throw new Error('As senhas não conferem.');
        const { data, error } = await sb.auth.signUp({ email: v(f, 'email'), password: s1, options: { data: { nome, cpf, cargo: v(f, 'cargo') }, emailRedirectTo: location.href.split('#')[0] } });
        if (error) throw error;
        if (!data.session) { tLogin(); msg('Conta criada. Abra o e-mail de confirmação que enviamos e depois entre.', true); return; }
        await passo();
      });
  }
  function tEsqueci() {
    tela('<h2>Esqueci a senha</h2><form class="g"><label class="full">E-mail<input name="email" type="email" required></label><button class="btn p full" type="submit">Enviar link</button></form><p style="margin-top:10px"><a href="#" data-go="login">Voltar</a></p>',
      async f => { const { error } = await sb.auth.resetPasswordForEmail(v(f, 'email'), { redirectTo: location.href.split('#')[0] }); if (error) throw error; msg('Se o e-mail estiver cadastrado, você vai receber o link em instantes.', true); });
  }
  function tNovaSenha() {
    tela('<h2>Nova senha</h2><form class="g"><label>Nova senha<input name="s1" type="password" minlength="8" autocomplete="new-password" required></label><label>Repita<input name="s2" type="password" required></label><button class="btn p full" type="submit">Salvar senha</button></form>',
      async f => { const a = f.querySelector('[name=s1]').value; if (a.length < 8) throw new Error('A senha deve ter pelo menos 8 caracteres.'); if (a !== f.querySelector('[name=s2]').value) throw new Error('As senhas não conferem.'); const { error } = await sb.auth.updateUser({ password: a }); if (error) throw error; recuperando = false; await passo(); });
  }
  async function tCadastrar2FA() {
    const fs = await sb.auth.mfa.listFactors();
    for (const f of (fs.data && fs.data.all) || []) if (f.factor_type === 'totp' && f.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Diligências RTD ' + new Date().toISOString().slice(0, 16) });
    if (error) throw error;
    tela('<h2>Ativar 2 fatores</h2><ol class="note" style="padding-left:18px;margin:6px 0 10px"><li>Instale o <b>Google Authenticator</b> ou o <b>Microsoft Authenticator</b> no celular.</li><li>No app, toque em <b>+</b> e leia o QR abaixo (ou digite a chave).</li><li>Digite o código de 6 números que aparecer.</li></ol>' +
      '<div style="text-align:center"><img alt="QR do autenticador" src="' + esc(data.totp.qr_code) + '" style="width:200px;height:200px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:6px"></div>' +
      '<p class="note" style="text-align:center;word-break:break-all">Chave: <b style="font-family:monospace;letter-spacing:.06em">' + esc(data.totp.secret) + '</b></p>' +
      '<form class="g"><label class="full">Código do autenticador<input name="cod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required style="text-align:center;font-size:24px;letter-spacing:.3em"></label><button class="btn p full" type="submit">Confirmar e ativar</button></form><p style="margin-top:10px"><a href="#" data-go="sair">Sair</a></p>',
      async f => { const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code: v(f, 'cod') }); if (error) throw error; marca2fa(); await passo(); });
  }
  function tCodigo(factor) {
    tela('<h2>Código de verificação</h2><p class="note">Abra o aplicativo autenticador e digite o código de 6 números de <b>Diligências RTD</b>.</p>' +
      '<form class="g"><label class="full">Código<input name="cod" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}" required style="text-align:center;font-size:24px;letter-spacing:.3em"></label><button class="btn p full" type="submit">Verificar</button></form>' +
      '<p class="note" style="margin-top:10px">Perdeu o celular com o autenticador? Peça ao gestor para redefinir o seu 2º fator. <a href="#" data-go="sair">Sair</a></p>',
      async f => { const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: v(f, 'cod') }); if (error) throw error; marca2fa(); await passo(); });
    const i = box.querySelector('[name=cod]'); i.addEventListener('input', () => { if (/^\d{6}$/.test(i.value)) box.querySelector('form').requestSubmit(); });
  }
  function tAguarda(p) {
    tela('<h2>Aguardando liberação</h2><p>Olá, <b>' + esc(p.nome || '') + '</b>. Sua conta foi criada com 2 fatores. Agora o gestor precisa liberar o seu acesso no painel.</p><form><button class="btn p" type="submit">Verificar de novo</button></form><p style="margin-top:10px"><a href="#" data-go="sair">Sair</a></p>', async () => passo());
  }
  async function passo() {
    if (recuperando) return tNovaSenha();
    const { data: s } = await sb.auth.getSession();
    if (!s.session) return tLogin();
    const fs = await sb.auth.mfa.listFactors(); if (fs.error) throw fs.error;
    const tot = (fs.data.totp || []).filter(f => f.status === 'verified');
    if (!tot.length) return tCadastrar2FA();
    const al = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (al.data.currentLevel !== 'aal2') return tCodigo(tot[0]);
    if (Date.now() - (+localStorage.getItem('rtd-2fa-em') || 0) > HORAS * 3600e3) { await sb.auth.signOut(); tLogin(); msg('Sessão encerrada após ' + HORAS + ' horas. Entre de novo.'); return; }
    const { data: p, error } = await sb.from('perfis').select('*').eq('id', s.session.user.id).single();
    if (error) throw error;
    if (!p.ativo) return tAguarda(p);
    if (opt.exigeGestor && !p.gestor) { tela('<h2>Acesso restrito</h2><p>O painel é exclusivo do Oficial e do gestor.</p><p><a href="#" data-go="sair">Sair</a></p>'); return; }
    N.perfil = { ...p, email: s.session.user.email };
    resolve(N.perfil);
  }
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') { recuperando = true; tNovaSenha(); } });
  passo().catch(e => { tLogin(); msg(pt(e)); });
});

N.sair = async () => { try { localStorage.removeItem('rtd-2fa-em'); } catch (e) {} try { await N.fimRota(); } catch (e) {} try { await N.sb.auth.signOut(); } catch (e) {} N.perfil = null; };

/* ---------------- fila para quando estiver sem internet ---------------- */
const OKEY = 'rtd-fila';
const fila = () => { try { return JSON.parse(localStorage.getItem(OKEY)) || []; } catch (e) { return []; } };
const gravaFila = f => { try { localStorage.setItem(OKEY, JSON.stringify(f)); } catch (e) {} };
let enviando = false;
N.pendentes = () => fila().length;
N.esvaziar = async () => {
  if (!N.sb || !N.perfil || enviando || !navigator.onLine) return;
  enviando = true;
  try {
    let f = fila();
    while (f.length) {
      const it = f[0]; let r;
      if (it.t === 'nota') r = await N.sb.from('notas').upsert(it.row);
      else if (it.t === 'ev') r = await N.sb.from('eventos').insert(it.row);
      else if (it.t === 'excl') r = await N.sb.from('notas').update({ excluida: true, atualizado_por: N.perfil.id }).eq('id', it.id);
      else if (it.t === 'rota') r = await N.sb.from('rotas').insert(it.row);
      else if (it.t === 'anexo') { const b = await (await fetch(it.data)).blob(); r = await N.sb.storage.from('anexos').upload(it.path, b, { contentType: 'image/jpeg', upsert: false }); if (r.error && /exists|Duplicate/i.test(r.error.message)) r = {}; }
      if (r && r.error) { if (/JWT|auth|network|fetch/i.test(r.error.message)) break; console.warn('RTD: descartado da fila', it.t, r.error.message); }
      f = fila(); f.shift(); gravaFila(f);
    }
  } catch (e) { /* sem rede: tenta depois */ }
  enviando = false;
  if (N.aoMudarFila) N.aoMudarFila(fila().length);
};
const enfileira = it => { const f = fila(); if (it.t === 'nota') { const i = f.findIndex(x => x.t === 'nota' && x.row.id === it.row.id); if (i >= 0) { f[i] = it; gravaFila(f); return N.esvaziar(); } } f.push(it); gravaFila(f); if (N.aoMudarFila) N.aoMudarFila(f.length); N.esvaziar(); };
addEventListener('online', () => N.esvaziar());
setInterval(() => N.esvaziar(), 30000);

/* ---------------- notificações ---------------- */
const linha = n => ({ id: n.id, protocolo: n.protocolo || null, nome: n.nome || null, cidade: n.cidade || null, status: n.status || null, proxima_data: (n.proxima && n.proxima.data) || null, dados: n, atualizado_por: N.perfil.id, excluida: false });
N.enviarNotas = notas => {
  if (!N.perfil) return;
  for (const n of notas) { const j = JSON.stringify(n); if (N.hashes[n.id] === j) continue; N.hashes[n.id] = j; enfileira({ t: 'nota', row: linha(n) }); }
};
N.excluir = id => { if (!N.perfil) return; delete N.hashes[id]; enfileira({ t: 'excl', id }); };
N.puxar = async () => {
  const { data, error } = await N.sb.from('notas').select('dados,excluida,atualizado_em').eq('excluida', false).limit(5000);
  if (error) throw error;
  const out = data.map(r => r.dados); out.forEach(n => N.hashes[n.id] = JSON.stringify(n)); return out;
};
N.ouvir = async (tabelas, cb) => {
  // o canal de tempo real precisa do token já com 2 fatores (aal2)
  const { data } = await N.sb.auth.getSession(); if (data.session) await N.sb.realtime.setAuth(data.session.access_token);
  let ch = N.sb.channel('rtd-' + Math.random().toString(36).slice(2));
  for (const t of tabelas) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, p => cb(t, p));
  ch.subscribe();
  return ch;
};
N.recebida = row => { if (row && row.dados) N.hashes[row.id] = JSON.stringify(row.dados); };

/* ---------------- eventos, rota, posição, anexos ---------------- */
N.evento = (nota_id, acao, det, extra) => { if (!N.perfil) return; enfileira({ t: 'ev', row: { nota_id: nota_id || null, acao, det: det || '', no_aparelho: new Date().toISOString(), lat: extra && extra.lat != null ? extra.lat : null, lng: extra && extra.lng != null ? extra.lng : null } }); };
N.rota = r => { if (!N.perfil || !r || !r.ordem) return; enfileira({ t: 'rota', row: { data: r.data, ordem: r.ordem, geo: r.geo || null, km: r.km, min: r.min } }); };
N.anexo = (nota_id, id, dataUrl) => { if (!N.perfil || !dataUrl) return; enfileira({ t: 'anexo', path: nota_id + '/' + id + '.jpg', data: dataUrl }); };
N.urlAnexo = async path => { const { data } = await N.sb.storage.from('anexos').createSignedUrl(path, 600); return data && data.signedUrl; };
let ultPos = 0, ultTraj = null;
const dist = (a, b) => { const R = 6371e3, r = x => x * Math.PI / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng); const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
N.posicao = async p => {
  if (!N.perfil || !navigator.onLine || !p) return;
  const t = Date.now();
  try {
    if (t - ultPos > 15000) { ultPos = t; await N.sb.from('posicoes').upsert({ uid: N.perfil.id, lat: p.lat, lng: p.lng, acc: p.acc, em: new Date().toISOString(), em_rota: true }); }
    if (!ultTraj || (dist(ultTraj, p) > 40 && t - ultTraj.t > 20000) || t - ultTraj.t > 120000) { ultTraj = { lat: p.lat, lng: p.lng, t }; await N.sb.from('trajetos').insert({ lat: p.lat, lng: p.lng, acc: p.acc }); }
  } catch (e) {}
};
N.fimRota = async () => { if (!N.perfil) return; ultPos = 0; ultTraj = null; try { await N.sb.from('posicoes').update({ em_rota: false, em: new Date().toISOString() }).eq('uid', N.perfil.id); } catch (e) {} };

window.Nuvem = N;
})();
