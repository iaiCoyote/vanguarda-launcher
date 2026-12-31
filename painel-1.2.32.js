// Vanguarda Launcher — painel de automação
// Copyright (c) 2026 Comunidade Legend Remake. Licença MIT (ver LICENSE).
// Roda na página do launcher oficial (servidor.legendremake.com/h5/), onde cada conta é um iframe.
(() => {
  if (window.__painelLR) { window.__painelLR.mostrar(); return; }
  window.__painelLR = { carregando: true };

  // ---------- módulos do jogo (funciona com e sem empacotamento) ----------
  // Resolve módulos do jogo mesmo depois do empacotamento (js/c/*.js com nomes curtos).
  // Uso: await __lrMod(w, 'app/jogo_atual.js') → objeto com os nomes ORIGINAIS (jogoAtual, OPCOES_FPS…).
  (function (raiz) {
    const cache = raiz.__lrModCache = raiz.__lrModCache || {};   // por versão: { chunks: Map, mods: {} }

    async function texto(url) { const r = await fetch(url); if (!r.ok) throw new Error(r.status + ' ' + url); return r.text(); }

    async function versao(w) {
      const base = '/h5/' + w.__baseJs + 'js/';
      let v = cache[base];
      if (v) return v.pronto;
      v = cache[base] = { base, chunks: new Map(), mods: {}, janelas: new WeakMap() };
      v.pronto = (async () => {
        const main = await texto(base + 'main.js');
        v.empacotado = /from\s*["']\.\/c\/[A-Za-z0-9_-]+\.js["']/.test(main);
        if (!v.empacotado) return v;
        const fila = [...main.matchAll(/["']\.\/c\/([A-Za-z0-9_-]+\.js)["']/g)].map(m => m[1]);
        while (fila.length) {
          const lote = fila.splice(0, 32);
          await Promise.all(lote.map(async n => {
            if (v.chunks.has(n)) return; v.chunks.set(n, '');
            try {
              const t = await texto(base + 'c/' + n); v.chunks.set(n, t);
              for (const m of t.matchAll(/["']\.\/([A-Za-z0-9_-]+\.js)["']/g)) if (!v.chunks.has(m[1])) fila.push(m[1]);
            } catch (_) { v.chunks.delete(n); }
          }));
        }
        return v;
      })();
      return v.pronto;
    }

    // nomes exportados pelo arquivo original (o servidor ainda serve as cópias soltas)
    // valor de uma declaração até a vírgula/ponto e vírgula do mesmo nível
    function valorEm(t, i) {
      let d = 0, s = i, q = null;
      for (; i < t.length && i - s < 400; i++) {
        const c = t[i];
        if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
        if (c === '"' || c === "'" || c === '`') { q = c; continue; }
        if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) { if (d === 0) break; d--; }
        else if (d === 0 && (c === ',' || c === ';' || c === '\n')) break;
      }
      return t.slice(s, i);
    }
    const PAL = new Set(['true', 'false', 'null', 'undefined', 'new', 'return', 'function', 'typeof', 'void', 'this', 'let', 'const', 'var', 'if', 'else', 'for', 'of', 'in', 'try', 'catch']);
    const normaliza = v => v.replace(/\btrue\b/g, '!0').replace(/\bfalse\b/g, '!1').replace(/'/g, '"').replace(/\s+/g, '')
      .replace(/(^|[^.\w$])([A-Za-z_$][\w$]*)/g, (m, a, id) => PAL.has(id) ? m : a + 'X');
    function exportsOriginais(t) {
      const out = [];
      for (const m of t.matchAll(/export\s+(?:async\s+)?(function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)\s*(=?)/g)) {
        const ini = m[3] ? normaliza(valorEm(t, m.index + m[0].length)) : '';
        out.push({ nome: m[2], tipo: m[1], ini });
      }
      for (const m of t.matchAll(/export\s*\{([^}]*)\}/g))
        for (const p of m[1].split(',')) { const s = p.trim().split(/\s+as\s+/); if (s[0]) out.push({ nome: (s[1] || s[0]).trim(), tipo: '?', ini: '' }); }
      return out;
    }

    function mapaExport(t) {   // export{a,c as b} → local→[aliases]
      const mp = new Map();
      for (const m of t.matchAll(/export\s*\{([^}]*)\}/g))
        for (const p of m[1].split(',')) { const s = p.trim().split(/\s+as\s+/); if (!s[0]) continue; const loc = s[0].trim(), al = (s[1] || s[0]).trim(); if (!mp.has(loc)) mp.set(loc, []); mp.get(loc).push(al); }
      return mp;
    }
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // acha, num chunk, o nome local de um export original
    // esbuild keepNames: "f(local,"nome")" ou "local=f(<valor>,"nome")"; segue "var X=local" se preciso
    function porMarca(t, nome, exp) {
      const alvo = ',"' + nome + '")';
      for (let k = t.indexOf(alvo); k >= 0; k = t.indexOf(alvo, k + 1)) {
        let d = 0, i = k - 1, q = null;
        for (; i >= 0 && k - i < 4000; i--) {
          const c = t[i];
          if (q) { if (c === q && t[i - 1] !== '\\') q = null; continue; }
          if (c === '"' || c === "'" || c === '`') { q = c; continue; }
          if (')]}'.includes(c)) d++; else if ('([{'.includes(c)) { if (d === 0) break; d--; }
        }
        if (i < 0 || t[i] !== '(') continue;
        const fn = /[A-Za-z_$][\w$]*$/.exec(t.slice(Math.max(0, i - 40), i)); if (!fn) continue;
        const antes = t.slice(Math.max(0, i - fn[0].length - 60), i - fn[0].length);
        let loc = null;
        const atrib = /([A-Za-z_$][\w$]*)\s*=\s*$/.exec(antes);
        if (atrib) loc = atrib[1];
        else { const a = /^\s*([A-Za-z_$][\w$]*)\s*,/.exec(t.slice(i + 1, k + 1)); if (a) loc = a[1]; }
        if (!loc) continue;
        if (exp.has(loc)) return loc;
        const al = new RegExp('(?:\\bvar|\\blet|\\bconst|,)\\s*([A-Za-z_$][\\w$]*)\\s*=\\s*' + esc(loc) + '\\s*[,;]').exec(t);
        if (al && exp.has(al[1])) return al[1];
        return loc;
      }
      return null;
    }
    function localDe(t, e, exp, usados) {
      const pm = porMarca(t, e.nome, exp);
      if (pm && exp.has(pm)) return pm;
      if (e.ini) {   // const: mesmo valor (nomes trocados por X), entre os exportados ainda livres, na ordem do arquivo
        for (const m of t.matchAll(/(?:\bvar|\blet|\bconst|,)\s*([A-Za-z_$][\w$]*)\s*=(?!=|>)/g)) {
          const loc = m[1]; if (!exp.has(loc) || usados.has(loc)) continue;
          if (normaliza(valorEm(t, m.index + m[0].length)) === e.ini) return loc;
        }
      }
      if (exp.has(e.nome) && !usados.has(e.nome)) return e.nome;
      return null;
    }

    async function lrMod(w, caminho, seco) {
      const v = await versao(w);
      if (!v.empacotado) return w.eval(`import('${w.location.origin}${v.base}${caminho}')`);
      const ch = caminho;
      if (!v.mods[ch]) v.mods[ch] = (async () => {
        const orig = exportsOriginais(await texto(v.base + caminho));
        if (!orig.length) throw new Error('sem exports: ' + caminho);
        // chunk com mais marcas de nome das funções/classes
        let melhor = null, pts = 0;
        for (const [n, t] of v.chunks) {
          if (!t) continue; let p = 0;
          for (const e of orig) if (t.includes('"' + e.nome + '")')) p += 2;
          if (p > pts) { pts = p; melhor = n; }
        }
        if (!melhor) throw new Error('módulo não encontrado no pacote: ' + caminho);
        const t = v.chunks.get(melhor); const exp = mapaExport(t);
        const mapa = {}; const falta = []; const usados = new Set();
        // funções/classes primeiro (marcadas pelo nome), depois as constantes
        for (const e of [...orig].sort((a, b) => (a.ini ? 1 : 0) - (b.ini ? 1 : 0))) {
          const loc = localDe(t, e, exp, usados); const al = loc && exp.get(loc);
          if (al) { usados.add(loc); mapa[e.nome] = al[0]; } else falta.push(e.nome);
        }
        return { chunk: melhor, mapa, falta };
      })();
      v.mods[ch].catch(() => { delete v.mods[ch]; });
      const info = await v.mods[ch];
      if (seco) return info;
      // o mapeamento vale para a versão inteira; o módulo é de CADA aba (cada uma tem o seu jogo)
      const doc = w.document;   // a janela é a mesma depois de recarregar; o documento não
      let porJanela = v.janelas.get(doc); if (!porJanela) { porJanela = {}; v.janelas.set(doc, porJanela); }
      if (!porJanela[caminho]) {
        porJanela[caminho] = (async () => {
          const mod = await w.eval(`import('${w.location.origin}${v.base}c/${info.chunk}')`);
          const obj = {};
          for (const [n, al] of Object.entries(info.mapa)) Object.defineProperty(obj, n, { enumerable: true, get: () => mod[al] });
          Object.defineProperty(obj, '__lr', { value: { chunk: info.chunk, falta: info.falta } });
          return obj;
        })();
        porJanela[caminho].catch(() => { delete porJanela[caminho]; });
      }
      return porJanela[caminho];
    }
    raiz.__lrMod = lrMod;
  })(typeof window !== 'undefined' ? window : globalThis);
  const lrMod = (w, caminho) => window.__lrMod(w, caminho);

  const dorme = ms => new Promise(r => setTimeout(r, ms));
  const APP = window.lrApp || null;           // ponte do app Electron (temas, versão); ausente no navegador
  const PVP = 1;

  // ---------- acesso às contas ----------
  async function pegarJogo(frame) {
    const w = frame.contentWindow;
    if (!w || !w.__baseJs) return null;
    // a aba pode ter sido recarregada: o módulo guardado seria do jogo antigo ("morto")
    if (!frame.__jogoMod || frame.__jogoWin !== w || frame.__jogoDoc !== w.document) {
      frame.__jogoMod = await lrMod(w, 'app/jogo_atual.js'); frame.__jogoWin = w; frame.__jogoDoc = w.document;
    }
    const j = frame.__jogoMod.jogoAtual();
    return j && j.socket && j.jogador && j.jogador.id ? j : null;
  }

  // versão instantânea (para os timers): se a aba recarregou, reconecta em segundo plano
  function jogoSync(f) {
    const w = f.contentWindow;
    if (!w || !w.__baseJs) return null;
    if (!f.__jogoMod || f.__jogoWin !== w || f.__jogoDoc !== w.document) { if (!f.__reconectando) { f.__reconectando = 1; pegarJogo(f).catch(() => {}).finally(() => { f.__reconectando = 0; }); } return null; }
    try { return f.__jogoMod.jogoAtual(); } catch (_) { return null; }
  }

  async function contas() {
    const lista = [];
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = await pegarJogo(f);
        if (j) try { ligarAvisosGuilda(j); } catch (_) {}
        if (j) lista.push({ id: j.jogador.id, nome: j.jogador.apelido || ('#' + j.jogador.id), jogo: j, frame: f });
      } catch (e) { /* aba ainda carregando */ }
    }
    vistas.clear(); for (const c of lista) vistas.set(c.id, c.nome);
    lembrarMinhas(lista);
    return lista;
  }
  // contas logadas conhecidas (atualizado em segundo plano; abas recarregadas entram sozinhas)
  const vistas = new Map();
  // contas que passaram por este launcher nas últimas 24 h: continuam "minhas" mesmo caídas ou recarregando (id → última vez aberta)
  const MINHAS_MS = 24 * 3600e3, minhas = new Map(); let minhasSalvo = 0;
  try { for (const [id, t] of JSON.parse(localStorage.getItem('coyote_minhas') || '[]')) if (Date.now() - t < MINHAS_MS) minhas.set(id, t); } catch (_) {}
  function lembrarMinhas(lista) {
    const agora = Date.now(); let nova = false;
    for (const c of lista) { if (!minhas.has(c.id)) nova = true; minhas.set(c.id, agora); }
    if (!nova && agora - minhasSalvo < 60e3) return;
    for (const [id, t] of minhas) if (agora - t >= MINHAS_MS) minhas.delete(id);
    minhasSalvo = agora; try { localStorage.setItem('coyote_minhas', JSON.stringify([...minhas])); } catch (_) {}
  }
  const ehMinha = id => vistas.has(id) || Date.now() - (minhas.get(id) || 0) < MINHAS_MS;
  const poupar = id => cfg.campoPoupar !== false && ehMinha(id);   // Campo de Batalha: não atacar as próprias contas
  setInterval(async () => {
    const antes = [...vistas.keys()].join(',');
    try { await contas(); } catch (_) {}
    if ([...vistas.keys()].join(',') !== antes && typeof desenharSecao === 'function') { try { desenharSecao(); } catch (_) {} }
  }, 3000);

  const cena = j => (j.cena && j.cena.raiz && j.cena.raiz.name) || '';
  async function esperaCena(j, nomes, ms) {
    const alvo = [].concat(nomes); const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (alvo.includes(cena(j))) return true; await dorme(300); }
    return false;
  }

  // ---------- estado e placar ----------
  const estado = { modo: null, rodando: new Map(), placar: new Map(), msg: '' };
  // cada conta roda a SUA automação: id → { modo, token }. Iniciar uma automação só mexe nas contas marcadas nela.
  const porConta = new Map();
  const modosRodando = () => [...new Set([...porConta.values()].map(x => x.modo))];
  const rodandoModo = m => [...porConta.values()].some(x => x.modo === m);
  function atualizarModo() { const m = modosRodando(); estado.modo = m.length === 1 ? m[0] : m.length ? 'varias' : null; }
  function placar(c) {
    if (!estado.placar.has(c.id)) estado.placar.set(c.id, { nome: c.nome, v: 0, d: 0, status: '', modo: (porConta.get(c.id) || {}).modo || estado.ultimoModo });
    return estado.placar.get(c.id);
  }
  const status = (c, s) => { const p = placar(c); if (p.status !== s) { p.status = s; registro.push(new Date().toLocaleTimeString('pt-BR') + '  ' + (c.nome || c.id) + ': ' + s); if (registro.length > 500) registro.splice(0, 100); } desenhar(); };
  // grava os status num arquivo (pasta status) enquanto uma automação roda — dá para acompanhar de fora
  const registro = [];
  setInterval(() => {
    if (!window.lrApp || !window.lrApp.registrarStatus || (!estado.modo && !registro.length)) return;
    try {
      const h = new Date().toLocaleString('pt-BR');
      let agora = `Vanguarda Launcher · ${h}\nAutomações: ${modosRodando().join(', ') || 'nenhuma'}\n\n`;
      for (const [id, p] of estado.placar) agora += `${p.nome || id} [${p.modo || '-'}]: ${p.status || '-'}\n`;
      if (rodandoModo('natal') && window.__lrNatal) {
        const N = window.__lrNatal;
        agora += `\nRodada ${N.rodada} · presentes vistos pela equipe: ${N.presentes.size} (${[...N.presentes.values()].map(x => x.cor + (x.pego ? '✔' : '') + '@' + x.x + ',' + x.y + (x.viu ? ' por ' + x.viu : '')).join(' | ')})\nÁreas percorridas: ${N.vistos.size} · varreduras completas: ${N.varreduras | 0} · juntar equipe: ${N.juntar ? 'sim' : 'não'}\n`;
      }
      window.lrApp.registrarStatus(agora, registro.length ? registro.splice(0).join('\n') + '\n' : '');
    } catch (_) {}
  }, 2000);

  // ---------- Arena / Coliseu (salas PvP) ----------
  // Sequência validada: 5026 lista → 5023 cria sala → 5039 inicia (fila) → 157 luta → 4103 resultado.
  // Coliseu é solo: duas contas do launcher procurando ao mesmo tempo podem cair uma contra a outra (e o servidor não
  // conta o ganho). Então só UMA procura por vez; a próxima começa quando a anterior já achou o adversário.
  const filaPvp = { buscando: null, nome: '', desde: 0 };
  const ehColiseu = () => { const h = new Date().getHours(); return (h >= 9 && h < 11) || (h >= 21 && h < 23); };
  async function vezDeProcurar(c, ativo) {
    if (cc(c, 'pvpUmaPorVez') === false || !ehColiseu()) return true;
    while (ativo()) {
      // trava esquecida (conta que parou, caiu ou demorou demais): libera
      if (filaPvp.buscando && filaPvp.buscando !== c.id && Date.now() - filaPvp.desde > 150000) filaPvp.buscando = null;
      if (!filaPvp.buscando || filaPvp.buscando === c.id) { filaPvp.buscando = c.id; filaPvp.nome = c.nome; filaPvp.desde = Date.now(); return true; }
      status(c, `Coliseu: esperando ${filaPvp.nome} achar adversário`);
      await dorme(500);
    }
    return false;
  }
  const soltarVez = c => { if (filaPvp.buscando === c.id) filaPvp.buscando = null; };
  // Sala com mais gente: só o dono inicia a busca, e só depois que os outros derem "pronto" (5036), como nos botões do jogo.
  const tamanhoSala = s => Math.max(s.jogadores ? s.jogadores.size : 0, s.curCount | 0);
  const salaDeEquipe = j => { const s = j.salas.sala; return s && s.roomType === PVP && tamanhoSala(s) > 1 ? s : null; };
  // Luta em equipe carrega 8 lutadores em cada aba: com várias contas o processo de vídeo passava de 7 GB, caía e o jogo
  // reconectava no meio da luta. Aqui a aba usa a arte leve do próprio jogo (window.__meia) e guarda menos coisa na memória.
  function memoriaLeve(c, j, sim) {
    try {
      if (!sim && precisaLeve(c.id)) return;   // a conta ainda está numa automação: continua leve
      const w = c.frame.contentWindow; if (!w || !!w.__lrLeve === !!sim) return;
      if (sim && !podeLeve(c.id)) return;
      if (sim) { 
        const ld = w.Laya && w.Laya.loader; w.__lrLeve = { meia: w.__meia, teto: w.__tetoCacheMB, fila: ld && ld.maxLoader }; w.__meia = true; w.__tetoCacheMB = NO_CELULAR ? 96 : 160;
        if (ld && ld.maxLoader > 4) ld.maxLoader = 4;   // 12 desenhos por vez em cada aba estouravam a RAM no começo da luta
        // solta a pré-carga da luta, que o jogo guarda em qualidade cheia (como ele mesmo faz com a aba escondida)
        const pre = j && j._preCarga; if (pre && pre.segurados) { for (const s of pre.segurados.values()) j.cache.soltar(s); pre.segurados.clear(); }
      }
      else { if (w.Laya && w.Laya.loader && w.__lrLeve.fila) w.Laya.loader.maxLoader = w.__lrLeve.fila; w.__meia = w.__lrLeve.meia; w.__tetoCacheMB = w.__lrLeve.teto; w.__lrLeve = null; }
      if (j && j.cache && j.cache.limpar) j.cache.limpar();   // solta só o que não está em uso
    } catch (_) {}
  }
  // Vale para TODA automação (Natal, Mina, chefões, guilda, Multiplayer, diárias...): com 3 contas ou mais, cheias de
  // desenhos em qualidade cheia, o processo de vídeo passava de 7 GB, caía e todas as contas recarregavam juntas.
  const podeLeve = id => cc(id, 'memoriaEquipe') !== false && document.querySelectorAll('iframe').length >= (NO_CELULAR ? 2 : 3);   // celular tem menos memória: já vale com 2 contas
  const precisaLeve = id => porConta.has(id) && podeLeve(id);
  function cuidarMemoria() {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const w = f.contentWindow; if (!w) continue;
        let j = null; try { j = jogoSync(f); } catch (_) {}
        const dentro = !!(j && j.jogador && j.jogador.id), id = dentro ? j.jogador.id : f.__contaOk && f.__contaOk.id; if (id == null) continue;
        const c = { id, frame: f };
        if (precisaLeve(id)) {
          memoriaLeve(c, dentro ? j : null, true);   // aba recarregando: já volta leve, antes de o jogo abrir
          const ld = w.Laya && w.Laya.loader, g = w.__lrLeve;
          if (g && ld && ld.maxLoader > 4) { if (!g.fila) g.fila = ld.maxLoader; ld.maxLoader = 4; }   // ligou antes de o jogo carregar
        } else if (dentro && w.__lrLeve && ['castelo', 'ceu'].includes(cena(j)) && !pvpDono.has(id) && !campoDono.has(id)) memoriaLeve(c, j, false);
      } catch (_) {}
    }
  }
  setInterval(cuidarMemoria, 1000);
  // aberto pelo relógio ou pelo aviso do próprio jogo (há dias com horário diferente)
  const pvpAberto = j => !!pvpAgora() || !!j.salas.isPVPStart;
  // espera a luta da equipe começar. 'luta' · 'tempo' (dono procurou 2 min e não achou) · 'rever' (sala mudou, ou hora de conferir a conexão)
  async function lutaDaEquipe(c, j, ativo) {
    memoriaLeve(c, j, true);
    const eu = j.jogador.id | 0, t0 = Date.now(); let ultimo = 0, procurando = 0;
    while (ativo()) {
      if (cena(j) === 'batalha') return 'luta';
      const s = salaDeEquipe(j); if (cena(j) !== 'sala' || !s) return 'rever';
      const agora = Date.now();
      if ((s.houseOwnerId | 0) !== eu) {
        const m = s.getPlayerByUserId(eu);
        if (m && (m.roomState | 0) === 0) { if (agora - ultimo > 5000) { ultimo = agora; j.salas.pronto(1); } status(c, 'Equipe: dando pronto'); }
        else status(c, 'Equipe: pronto, esperando o dono da sala');
        if (agora - t0 > 30000) return 'rever';
      } else {
        const faltam = [...s.jogadores.values()].filter(p => (p.userId | 0) !== eu && (p.roomState | 0) === 0);
        const chegando = tamanhoSala(s) - s.jogadores.size;
        if ((s.roomState | 0) === 2) { procurando = procurando || agora; status(c, `Equipe de ${tamanhoSala(s)}: procurando adversário`); }   // 2 = na fila
        else if (faltam.length || chegando > 0) {
          procurando = 0; status(c, 'Equipe: esperando pronto de ' + (faltam.map(p => (p.baseHero && p.baseHero.nickName) || p.userId).join(', ') || 'quem está entrando'));
          if (agora - t0 > 30000) return 'rever';
        } else if (agora - ultimo > 8000) { ultimo = agora; procurando = procurando || agora; status(c, `Equipe de ${tamanhoSala(s)}: procurando adversário`); j.salas.iniciar(0); }
        if (procurando && agora - procurando > 120000) return 'tempo';
      }
      await dorme(500);
    }
    return 'rever';
  }
  const pvpDono = new Map();   // conta → a execução do bot de Arena/Coliseu que vale agora
  const pvpLigado = id => { const f = pvpDono.get(id); return !!f && !!f(); };
  async function loopPvp(c, ativo) {
    pvpDono.set(c.id, ativo);
    try { return await lutarPvp(c, ativo); } finally { if (pvpDono.get(c.id) === ativo) pvpDono.delete(c.id); }
  }
  async function lutarPvp(c, ativo) {
    const f = c.frame, vez = f.__pvpVez = {};
    try { return await rodadasPvp(c, ativo); }
    finally {   // volta aos desenhos normais depois da luta, sem segurar a próxima tarefa
      const j = c.jogo; esperaCena(j, ['sala', 'castelo', 'ceu'], 240000).then(() => { if (f.__pvpVez === vez) memoriaLeve(c, j, false); }).catch(() => {});
    }
  }
  async function rodadasPvp(c, ativo) {
    let j = c.jogo; let semLuta = 0, equipe = 0, desdeEquipe = 0;   // equipe = quantos eram na última luta em equipe
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null);
        if (!novo) { status(c, 'Aguardando o jogo carregar'); await dorme(3000); continue; }
        if (novo !== j) { j = c.jogo = novo; }
        const cn = cena(j);
        if (cn === 'batalha') { status(c, 'Em combate'); await esperaCena(j, ['sala', 'castelo', 'ceu'], 240000); continue; }
        if (cn !== 'sala') {
          status(c, 'Criando sala');
          j.salas.pedirLista(PVP); await dorme(800);
          j.salas.criarSala(PVP);
          if (!await esperaCena(j, 'sala', 15000)) { status(c, 'Não entrou na sala — tentando de novo'); await dorme(5000); continue; }
          await dorme(1500);
        }
        // logo depois da luta em equipe os outros ainda podem estar voltando para a sala
        if (equipe && !salaDeEquipe(j)) { status(c, 'Equipe: esperando os outros voltarem'); for (let i = 0; i < 40 && ativo() && !salaDeEquipe(j); i++) await dorme(500); }
        const time = salaDeEquipe(j); equipe = time ? tamanhoSala(time) : 0;
        desdeEquipe = time ? desdeEquipe || Date.now() : 0;
        // o Coliseu é 1 contra 1: se a equipe não conseguir luta em 2 min nesse horário, cada conta vai para a própria sala
        if (time && ehColiseu() && Date.now() - desdeEquipe > 120000) {
          status(c, 'Coliseu é solo: saindo da sala da equipe'); equipe = desdeEquipe = 0; j.salas.sair();
          await esperaCena(j, ['castelo', 'ceu'], 15000); await dorme(1500); continue;
        }
        if (time) {
          const x = await lutaDaEquipe(c, j, ativo);
          if (x === 'tempo') throw new Error('sem adversário');
          if (x === 'luta') desdeEquipe = 0;
          else { if (!pvpAberto(j)) { status(c, 'Parado: fora do horário'); return; } await dorme(500); continue; }
        } else {
          memoriaLeve(c, j, false);
          if (!await vezDeProcurar(c, ativo)) break;
          status(c, 'Procurando adversário');
          try {
            j.salas.iniciar(0);
            await j.socket.esperar(157, 120000);          // luta encontrada
          } finally { await dorme(800); soltarVez(c); }   // já em combate: a próxima conta pode procurar
        }
        status(c, 'Em combate');
        const pk = await j.socket.esperar(4103, 240000); // relatório
        // battleResult: 2 = derrota (confirmado). Qualquer outro valor conta como vitória até confirmarmos o código.
        const r = pk.msg.int(1);
        if (r === 2) placar(c).d++; else { placar(c).v++; console.info('[painelLR] resultado', r); }
        semLuta = 0;
        status(c, 'Rodada concluída');
        await esperaCena(j, 'sala', equipe ? 60000 : 20000);
        await dorme(2000);
      } catch (e) {
        if (equipe && cena(j) === 'batalha') continue;   // luta longa da equipe: segue acompanhando
        semLuta++;
        status(c, 'Sem luta (' + semLuta + ')');
        // na equipe quem cancela é o dono, como no botão do jogo; os outros continuam prontos
        try { if (!equipe) j.salas.cancelarBusca && j.salas.cancelarBusca(); else if (salaDeEquipe(j) && (j.salas.sala.houseOwnerId | 0) === (j.jogador.id | 0)) j.salas.cancelarBusca(true); } catch (_) {}
        if (semLuta >= 3) {
          if (!pvpAberto(j)) { status(c, 'Parado: sem entradas ou fora do horário'); return; }
          if (c.__piloto && !equipe) { status(c, 'Sem adversário — o piloto tenta de novo daqui a pouco'); return; }
          status(c, 'Sem adversário — tento de novo em 5 min'); const volta = Date.now() + 5 * 60e3;
          while (ativo() && pvpAberto(j) && Date.now() < volta) await dorme(1000);
          semLuta = 0; continue;
        }
        await dorme(5000);
      }
    }
    soltarVez(c);
    status(c, 'Parado');
  }

  // ---------- Chefão Global ----------
  // Validado ao vivo (Dragão Infernal, 17h): quando o estado vira 0 (aberto) entra pela mesma função da janela
  // do jogo (entrarPelaJanela → 8258). O jogo leva ao mapa do chefão ("campanha") e começa a luta sozinho;
  // ao morrer (resultado 2) volta ao mapa e reentra na luta por conta própria. O painel só liga o Auto,
  // conta as lutas e volta ao castelo quando o chefão fecha.
  async function loopChefao(c, ativo) {
    let j = c.jogo; const cm = () => j.chefeMundial; let lutas = 0, entrouEm = 0;
    const off = j.socket.ao(4103, () => { if (cena(j) === 'batalha' || cena(j) === 'campanha') { lutas++; placar(c).v = lutas; } });
    try {
      while (ativo()) {
        try {
          const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
          try { cm().pedirEstados && cm().pedirEstados(); } catch (_) {}
          const tpls = await cm().templates();
          const aberto = tpls.find(t => cm().estado(t) === 0);
          const cn = cena(j);
          if (cn === 'batalha') { status(c, `Lutando com o chefão (${lutas} luta${lutas === 1 ? '' : 's'} até agora)`); await dorme(3000); continue; }
          if (cn === 'campanha') {
            if (!aberto && entrouEm) { status(c, 'Chefão encerrado — voltando ao castelo'); await irCastelo(j); break; }
            status(c, 'No mapa do chefão — aguardando a próxima luta'); await dorme(3000); continue;
          }
          if (!aberto) {
            const prox = tpls.filter(t => cm().estado(t) === 1).map(t => (t.CampaignName || 'Chefão') + ' (' + (t.OpenTime || '') + ')').join(' · ');
            status(c, entrouEm ? `Chefão encerrado · ${lutas} lutas` : 'Esperando abrir' + (prox ? ': ' + prox : ''));
            if (entrouEm) break;
            await dorme(5000); continue;
          }
          if (Date.now() - entrouEm < 20000) { await dorme(2000); continue; }
          status(c, 'Entrando no ' + (aberto.CampaignName || 'chefão'));
          entrouEm = Date.now();
          await cm().entrarPelaJanela(aberto);
          await esperaCena(j, ['campanha', 'batalha'], 15000);
        } catch (e) { status(c, 'Chefão: ' + e.message); await dorme(5000); }
      }
    } finally { try { off(); } catch (_) {} }
    if (!ativo()) status(c, 'Parado');
  }


  // ---------- Equipe de Natal (Caça aos Presentes) ----------
  // As 4 contas estão no launcher: o bot junta o que as 4 abas veem.
  //  · cor: cada conta não vê a sua; as outras veem → a cor vem delas
  //  · presentes: todo presente que QUALQUER conta enxergar entra numa memória comum da rodada
  //  · busca: sem presente conhecido da sua cor, cada conta vasculha a sua faixa do mapa (só chão andável)
  const NATAL = window.__lrNatal = window.__lrNatal || { rodada: -1, presentes: new Map(), vistos: new Set(), semCor: 0, juntar: false };
  const BLOCO = 8;   // células por bloco de busca (8 × 20 px)
  const hojeNatal = () => { const d = new Date(Date.now() - 5 * 3600e3); return d.toISOString().slice(0, 10); };   // o dia do jogo vira às 5h
  const idasHoje = id => +(localStorage.getItem('lrNatalIdas_' + id + '_' + hojeNatal()) || 0);
  const somarIda = id => localStorage.setItem('lrNatalIdas_' + id + '_' + hojeNatal(), String(idasHoje(id) + 1));
  // registra no log tudo que o servidor do evento responde (para entender o ranking)
  function natalResumo(d) {
    const o = {}; for (const k of Object.keys(d || {})) if (!['loja', 'cores', 'horario', 'agora'].includes(k)) o[k] = d[k];
    if (o.ida && o.ida.presentes) o.ida = Object.assign({}, o.ida, { presentes: o.ida.presentes.map(x => (x.cor + (x.pego ? '✔' : '') + '@' + x.x + ',' + x.y)) });
    if (o.ranking && o.ranking.lista) o.ranking = Object.assign({}, o.ranking, { lista: o.ranking.lista.slice(0, 5).map(x => ({ pos: x.pos, ms: x.ms, membros: (x.membros || []).map(y => y.nome).join('+') })) });
    let t = ''; try { t = JSON.stringify(o); } catch (_) { t = '(não deu para ler)'; }
    return t.length > 2500 ? t.slice(0, 2500) + '…' : t;
  }
  function natalEscutar(c, m) {
    if (!m || !m.ouvir || m.__lrEscuta) return; m.__lrEscuta = true;
    let ultEstado = 0;
    m.ouvir((ev, d) => {
      try {
        if (ev === 'estado' || ev === 'tempo') { if (Date.now() - ultEstado < 15000) return; ultEstado = Date.now(); }
        registro.push(new Date().toLocaleTimeString('pt-BR') + '  ' + c.nome + ' ⇐ servidor [' + ev + ']' + (d && d.aviso ? ' aviso: "' + d.aviso + '"' : '') + ' ' + natalResumo(d));
        if (ev === 'fim') {
          somarIda(c.id);
          // pede o ranking logo depois de cada ida, para ver se ela entrou
          setTimeout(() => { try { m.enviar({ acao: 'ranking' }); } catch (_) {} }, 3000);
        }
      } catch (_) {}
    });
  }
  function natalRodada(r) {
    if (NATAL.rodada === r) return;
    if (NATAL.rodada >= 0 && NATAL.semCor > 8) NATAL.juntar = true;   // cor demorou: o jogo pede proximidade → juntar no início
    NATAL.rodada = r; NATAL.presentes = new Map(); NATAL.vistos = new Set(); NATAL.semCor = 0;
  }
  function natalJuntarPresentes(todas, rodada) {
    for (const k of todas) {
      try {
        const ida = k.jogo.equipeNatal && k.jogo.equipeNatal.ida; if (!ida || ida.rodada !== rodada) continue;
        for (const p of ida.presentes || []) {
          const v = NATAL.presentes.get(p.id);
          if (!v) NATAL.presentes.set(p.id, { id: p.id, x: p.x, y: p.y, cor: p.cor, pego: !!p.pego, viu: k.nome });
          else if (p.pego) v.pego = true;
        }
      } catch (_) {}
    }
  }
  function natalMarcarVisto(cel) { const bx = Math.floor(cel[0] / BLOCO), by = Math.floor(cel[1] / BLOCO); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) NATAL.vistos.add((bx + dx) + '_' + (by + dy)); }
  // próximo bloco de chão ainda não visto, de preferência dentro da faixa desta conta
  function natalProximoBloco(grade, cel, faixa, nFaixas) {
    const bw = Math.ceil(grade.w / BLOCO), bh = Math.ceil(grade.h / BLOCO);
    const x0 = Math.floor(bw * faixa / nFaixas), x1 = Math.floor(bw * (faixa + 1) / nFaixas);
    let melhor = null, dMelhor = 1e9, fora = null, dFora = 1e9;
    for (let bx = 0; bx < bw; bx++) for (let by = 0; by < bh; by++) {
      if (NATAL.vistos.has(bx + '_' + by)) continue;
      const c = grade.vizinhaAndavel(bx * BLOCO + (BLOCO >> 1), by * BLOCO + (BLOCO >> 1), BLOCO >> 1); if (!c) continue;
      const d = Math.hypot(c[0] - cel[0], c[1] - cel[1]);
      if (bx >= x0 && bx < x1) { if (d < dMelhor) { dMelhor = d; melhor = c; } }
      else if (d < dFora) { dFora = d; fora = c; }
    }
    if (!melhor && !fora && NATAL.vistos.size) { NATAL.vistos.clear(); NATAL.varreduras = (NATAL.varreduras | 0) + 1; return natalProximoBloco(grade, cel, faixa, nFaixas); }   // mapa todo visto sem achar: recomeça
    return melhor || fora;
  }
  function natalCentroFaixa(grade, faixa, nFaixas) {
    const cx = Math.floor(grade.w * (faixa + 0.5) / nFaixas), cy = grade.h >> 1;
    for (let r = 0; r < Math.max(grade.w, grade.h); r += 4) { const c = grade.vizinhaAndavel(cx, cy + ((r / 4) % 2 ? r : -r), 6); if (c) return c; }
    return null;
  }
  async function loopNatal(c, ativo) {
    let j = c.jogo; let ultVer = 0, ultIni = 0, ultCeu = 0, ultClique = 0, ultAndar = 0, alvoAnt = 0, destino = null, outras = [], ultContas = 0, premio = false;
    const corNome = (m, id) => { try { return m.cor(id).nome || id; } catch (_) { return id; } };
    const irCel = (cn, cel) => { try { return cn.irPara(cel[0] * 20 + 10, cel[1] * 20 + 10, !1, !1, !0); } catch (_) { return false; } };
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
        const m = j.equipeNatal;
        if (!m) { status(c, 'Natal: o evento ainda não carregou nesta conta (abra a janela do evento uma vez)'); await dorme(4000); continue; }
        natalEscutar(c, m);
        const agora = Date.now(); const eu = j.jogador.id | 0;
        if (agora - ultVer > 20000) { ultVer = agora; try { m.enviar({ acao: 'ver' }); } catch (_) {} }
        if (agora - ultContas > 5000) { ultContas = agora; try { outras = (await contas()).filter(k => k.id !== eu); } catch (_) {} }
        const est = m.estado || {}; const ida = m.ida;
        if (!m.ativa) {
          const meta = Math.max(1, +cc(c, 'natalIdas') || 2), feitas = idasHoje(eu);
          placar(c).v = feitas;
          if (feitas >= meta) { status(c, `Natal: ${feitas} ida${feitas > 1 ? 's' : ''} feita${feitas > 1 ? 's' : ''} hoje ✔ (meta: ${meta})`); await dorme(5000); continue; }
          const eq = est.equipe, hr = est.horario || {};
          if (!eq) { status(c, 'Natal: monte a equipe no jogo (aba Equipe do evento)'); await dorme(4000); continue; }
          if (eq.lider !== eu) { status(c, 'Natal: na equipe — esperando o líder iniciar'); await dorme(3000); continue; }
          const precisa = est.jogadores || 4;
          if ((eq.membros || []).length < precisa) { status(c, `Natal: equipe com ${(eq.membros || []).length}/${precisa} — convide as outras contas`); await dorme(4000); continue; }
          const off = (eq.membros || []).find(x => !x.online); if (off) { status(c, `Natal: ${off.nome} está offline`); await dorme(4000); continue; }
          if (!hr.aberto) { status(c, hr.proximo ? 'Natal: esperando o horário abrir' : 'Natal: os horários de hoje acabaram'); await dorme(5000); continue; }
          // só a líder inicia, e só enquanto TODAS as contas da equipe que estão no launcher estiverem abaixo da meta
          const atrasadas = [c, ...outras].filter(k => (eq.membros || []).some(x => x.id === k.id) && idasHoje(k.id) < meta);
          if (!atrasadas.length) { status(c, `Natal: meta de ${meta} idas cumprida ✔`); await dorme(5000); continue; }
          if (agora - ultIni > 30000) { ultIni = agora; status(c, `Natal: iniciando a ida ${feitas + 1} de ${meta} (líder)`); m.enviar({ acao: 'iniciar' }); }
          await dorme(3000); continue;
        }
        const cn = j.cena;
        if (cena(j) !== 'ceu') {
          if (cena(j) !== 'batalha' && agora - ultCeu > 20000) { ultCeu = agora; status(c, 'Natal: indo ao Reino do Céu'); try { m._irAoCeu ? m._irAoCeu() : j.abrirJanela('irCeu'); } catch (_) {} }
          await dorme(2000); continue;
        }
        const p0 = cn.proprio, grade = cn.grade, nat = cn.natal;
        if (!p0 || !grade || !nat || !ida) { await dorme(800); continue; }
        // ordem fixa das contas da equipe (pela id) → faixa do mapa de cada uma
        const equipe = (ida.membros || []).map(x => x.id).sort((a, b) => a - b);
        const faixa = Math.max(0, equipe.indexOf(eu)), nF = Math.max(1, equipe.length);
        if (ida.fase !== 'rodada') {
          destino = null; alvoAnt = 0;
          // entre rodadas: cada conta já se posiciona na sua faixa (ou junto do líder, se o jogo exigir proximidade para ver as cores)
          let pos = null;
          if (NATAL.juntar) { const lid = outras.find(k => k.id === equipe[0]); const pp = lid && lid.jogo.cena && lid.jogo.cena.proprio; if (pp && pp.celula) pos = pp.celula; }
          else pos = natalCentroFaixa(grade, faixa, nF);
          if (pos && Math.hypot(pos[0] - p0.celula[0], pos[1] - p0.celula[1]) > 6 && agora - ultAndar > 5000) { ultAndar = agora; irCel(cn, pos); }
          status(c, `Natal: ${ida.fase === 'intervalo' ? 'intervalo — rodada ' + ((ida.rodada | 0) + 1) + ' em ' + m.restante() + 's' : 'aguardando a rodada'}${NATAL.juntar ? ' · juntando a equipe' : ' · indo para a faixa ' + (faixa + 1)}`);
          await dorme(1000); continue;
        }
        natalRodada(ida.rodada);
        const meu = (ida.membros || []).find(x => x.id === eu);
        if (meu && meu.pegou) { status(c, `Natal: rodada ${ida.rodada} — presente coletado ✔ (ajudando a achar os outros)`); }
        // memória comum: presentes vistos por qualquer conta + áreas já percorridas
        natalJuntarPresentes([c, ...outras], ida.rodada);
        natalMarcarVisto(p0.celula);
        // a minha cor, vista pelas outras contas
        let cor = null;
        for (const k of outras) {
          try { const mk = k.jogo.equipeNatal; const x = mk && mk.ida && (mk.ida.membros || []).find(y => y.id === eu); if (x && x.cor != null && mk.ida.rodada === ida.rodada) { cor = x.cor; break; } } catch (_) {}
        }
        // sem outra conta do launcher para ver: por eliminação (o jogo diz "1 de cada cor" — a minha é a que sobra das 3 que eu vejo)
        if (cor == null) {
          const deles = (ida.membros || []).filter(x => x.id !== eu).map(x => x.cor);
          if (deles.length === (ida.membros || []).length - 1 && deles.length && deles.every(x => x != null)) {
            const todas = new Set([...Object.keys(est.cores || {}), ...(ida.presentes || []).map(x => String(x.cor))]);
            for (const d of deles) todas.delete(String(d));
            if (todas.size === 1) { const k = [...todas][0]; const pr = (ida.presentes || []).find(x => String(x.cor) === k); cor = pr ? pr.cor : (/^\d+$/.test(k) ? +k : k); }
          }
        }
        if (cor == null && !(meu && meu.pegou)) {
          NATAL.semCor++;
          // perto da equipe para os outros enxergarem a minha cor
          const lid = outras.find(k => k.id !== eu && k.jogo.cena && k.jogo.cena.proprio);
          const pp = lid && lid.jogo.cena.proprio.celula;
          if (pp && Math.hypot(pp[0] - p0.celula[0], pp[1] - p0.celula[1]) > 5 && agora - ultAndar > 4000) { ultAndar = agora; irCel(cn, pp); }
          status(c, `Natal: rodada ${ida.rodada} — esperando ver a cor dos companheiros`); await dorme(700); continue;
        }
        if (nat.coleta) { status(c, `Natal: rodada ${ida.rodada} — coletando o presente ${corNome(m, cor)}`); await dorme(500); continue; }
        // presente da minha cor: no que esta conta vê, senão no que as outras viram
        const meus = cor == null || (meu && meu.pegou) ? [] : [...NATAL.presentes.values()].filter(x => !x.pego && x.cor === cor);
        const [cx, cy] = p0.celula;
        meus.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
        const alvo = meus[0];
        if (alvo) {
          const visivel = (ida.presentes || []).some(x => x.id === alvo.id && !x.pego);
          if (visivel) {
            if (nat.alvo !== alvo.id || alvoAnt !== alvo.id || agora - ultClique > 6000) { alvoAnt = alvo.id; ultClique = agora; nat._clicou({ dados: (ida.presentes || []).find(x => x.id === alvo.id) }); }
            status(c, `Natal: rodada ${ida.rodada} — cor ${corNome(m, cor)}, indo ao presente`);
          } else {
            if (!destino || destino[0] !== alvo.x || destino[1] !== alvo.y || agora - ultAndar > 6000) { destino = [alvo.x, alvo.y]; ultAndar = agora; irCel(cn, destino); }
            status(c, `Natal: rodada ${ida.rodada} — cor ${corNome(m, cor)}, indo ao presente que ${alvo.viu} achou`);
          }
          await dorme(500); continue;
        }
        // ninguém achou ainda: vasculha a sua faixa (chão andável, áreas não percorridas)
        const chegou = destino && Math.hypot(destino[0] - cx, destino[1] - cy) < 3;
        if (!destino || chegou || (p0.parado && agora - ultAndar > 2500) || agora - ultAndar > 9000) {
          destino = natalProximoBloco(grade, p0.celula, faixa, nF); ultAndar = agora;
          if (destino) irCel(cn, destino);
        }
        if (!(meu && meu.pegou)) status(c, `Natal: rodada ${ida.rodada} — cor ${corNome(m, cor)}, procurando na faixa ${faixa + 1} (${NATAL.presentes.size} presentes já vistos pela equipe)`);
        await dorme(600);
      } catch (e) { status(c, 'Natal: ' + e.message); await dorme(3000); }
    }
    if (!ativo()) status(c, 'Parado');
  }

  // ---------- Arredores (exploração / Astrolábio) ----------
  // Usa a busca automática do próprio jogo (botão de auto pesquisa) e vigia travamentos.
  async function loopArredores(c, ativo) {
    const j = c.jogo; const m = () => j.arqueologia || {};
    let ultExpl = -1, ultMudou = Date.now(), ultPos = '', posParada = Date.now(), destravadas = 0, avisouModo = false;
    while (ativo()) {
      try {
        const cn = cena(j);
        if (cn === 'batalha') { status(c, 'Em combate nos Arredores'); await esperaCena(j, 'cidade', 240000); continue; }
        if (cn !== 'cidade') {
          if (cn === 'sala') { j.salas.sair(); await dorme(2000); }
          status(c, 'Indo para os Arredores');
          await j.entrarCidadeExterna();
          const t0 = Date.now();
          while (Date.now() - t0 < 20000 && !(j.cena.carregado && j.cena.arqueologia)) await dorme(500);
          continue;
        }
        const arq = j.cena.arqueologia;
        if (!arq) { status(c, 'Exploração indisponível (nível < 15?)'); return; }
        const total = (m().comprados | 0) + (arq._max | 0);
        const feitos = m().explorados | 0;
        if (total - feitos <= 0) {
          arq.pararAuto(); status(c, `Exploração concluída (${feitos}/${total})`); placar(c).v = feitos;
          if (cc(c, 'arredoresMobs') && mobsFaltam(c) > 0) await cacarMobs(c, ativo);
          await j.entrarCastelo(); return;
        }
        // arqueologia (0) ou astrolábio (1): troca pelo botão do próprio jogo antes de procurar
        const querModo = { arqueologia: 0, astrolabio: 1 }[cc(c, 'arredoresModo')];
        if (querModo != null && (m().outerBtnState | 0) !== querModo && !arq._coletando) {
          if (querModo === 1 && !arq._astronomiaAberta) { if (!avisouModo) { avisouModo = true; toast(c.nome + ': astrolábio ainda não liberado nesta conta — exploração pulada'); }
            arq.pararAuto(); status(c, 'Astrolábio ainda não liberado — exploração pulada');
            if (cc(c, 'arredoresMobs') && mobsFaltam(c) > 0) await cacarMobs(c, ativo);
            await j.entrarCastelo(); return; }
          else { arq.pararAuto(); arq._modo(querModo); await dorme(800); }
        }
        placar(c).v = feitos;
        if (!arq._auto && !arq._emColeta) arq._procurar();
        // vigia de travamento
        const p = j.cena.proprio; const pos = p ? Math.round(p.lx / 40) + ',' + Math.round(p.ly / 40) : '';
        if (feitos !== ultExpl) { ultExpl = feitos; ultMudou = Date.now(); }
        if (pos !== ultPos) { ultPos = pos; posParada = Date.now(); }
        if (Date.now() - ultMudou > 45000 && Date.now() - posParada > 10000 && !arq._emColeta && p) {
          destravadas++; status(c, 'Destravando personagem…');
          arq.pararAuto();
          const ang = Math.random() * Math.PI * 2;
          j.cena.iniciarMovimento({ x: p.lx + Math.cos(ang) * 600, y: p.ly + Math.sin(ang) * 600, ponto: true });
          await dorme(4000); ultMudou = Date.now();
          continue;
        }
        status(c, `Explorando ${feitos}/${total} · ${(m().outerBtnState | 0) === 1 ? 'astrolábio' : 'arqueologia'}` + (destravadas ? ` · ${destravadas} destravada(s)` : ''));
        await dorme(3000);
      } catch (e) { status(c, 'Erro: ' + e.message); await dorme(5000); }
    }
    try { j.cena.arqueologia && j.cena.arqueologia.pararAuto(); } catch (_) {}
    status(c, 'Parado');
  }


  // ---------- Monstros dos Arredores (10 por dia: 5 normais, 3 elite, 1 chefão; sem chefão, completa com quaisquer) ----------
  // Tipo pelo MapPhysicsTempInfo.Property1: 1 normal · 2 elite · 3 chefão (4–6 = eventos/Eremitério: ignorados).
  // Ataque = o mesmo do "Atacar?" do jogo (enviarAtaque na posição do monstro), depois de andar até ele.
  const chaveMobs = c => 'lrMobs_' + idDe(c) + '_' + diaJogo();
  function mobsHoje(c) { try { return Object.assign({ n: 0, e: 0, b: 0 }, JSON.parse(localStorage.getItem(chaveMobs(c)) || '{}')); } catch (_) { return { n: 0, e: 0, b: 0 }; } }
  function somarMob(c, k) { const o = mobsHoje(c); o[k] = (o[k] | 0) + 1; try { localStorage.setItem(chaveMobs(c), JSON.stringify(o)); } catch (_) {} }
  function contagemMobs(c, cz) {
    const o = mobsHoje(c), ch = cz && cz.chefes || {};
    const n = Math.max(o.n, ch.count1 | 0), e = Math.max(o.e, ch.count2 | 0), b = Math.max(o.b, ch.count3 | 0);
    return { n, e, b, total: Math.max(n + e + b, o.n + o.e + o.b) };
  }
  function mobsFaltam(c) { const meta = Math.max(0, +cc(c, 'arredoresMobsMeta') || 10); const k = contagemMobs(c, c.jogo && c.jogo.cena && c.jogo.cena.chefes ? c.jogo.cena : null); return meta - k.total; }
  const classeMob = v => { const t = v && v.dado && v.dado.tempInfo; const p = t ? +t.Property1 : 0; return p === 1 ? 'n' : p === 2 ? 'e' : p === 3 ? 'b' : null; };
  async function cacarMobs(c, ativo) {
    const j = c.jogo; const meta = Math.max(0, +cc(c, 'arredoresMobsMeta') || 10);
    const ruins = new Set(); let derrotas = 0, passeios = 0;
    while (ativo()) {
      if (cena(j) === 'batalha') { await esperaCena(j, 'cidade', 300000); await dorme(1500); continue; }
      if (cena(j) !== 'cidade') { await j.entrarCidadeExterna(); const t0 = Date.now(); while (Date.now() - t0 < 20000 && !(j.cena.carregado && j.cena.proprio)) await dorme(500); continue; }
      const cz = j.cena; const eu = cz.proprio; if (!eu || !cz.carregado) { await dorme(800); continue; }
      const k = contagemMobs(c, cz);
      if (k.total >= meta) { status(c, `Monstros do dia: ${k.total}/${meta} ✔ (${k.n} normais · ${k.e} elite · ${k.b} chefão)`); return true; }
      // o que ainda falta: chefão (1) → elite (3) → normais (5) → qualquer um até a meta
      const nv = j.jogador.nivel | 0;
      const vivos = [...cz.monstros.entries()].filter(([key, v]) => !v.destroyed && classeMob(v) && !ruins.has(key) && ((v.dado.info.state | 0) === 1) && (+(v.dado.tempInfo && v.dado.tempInfo.Grades) || 0) <= nv + 5);
      const dist = v => Math.hypot(v.dado.x - eu.lx, v.dado.y - eu.ly);
      const de = cl => vivos.filter(([, v]) => classeMob(v) === cl).sort((a, b) => dist(a[1]) - dist(b[1]))[0];
      const falta = { b: k.b < 1, e: k.e < 3, n: k.n < 5 };
      let alvo = (falta.b && de('b')) || (falta.e && de('e')) || (falta.n && de('n'));
      if (!alvo && !falta.e && !falta.n) alvo = [de('n'), de('e')].filter(Boolean).sort((a, b) => dist(a[1]) - dist(b[1]))[0];   // extras
      if (!alvo && (falta.e || falta.n) && passeios >= 8) alvo = [de('n'), de('e')].filter(Boolean).sort((a, b) => dist(a[1]) - dist(b[1]))[0];
      if (!alvo) {
        // chefão conhecido no mapa? vai até lá; senão passeia para carregar outra área
        const boss = falta.b && (cz.chefes.bosslist || [])[0];
        if (++passeios > 16) { status(c, `Monstros: só ${k.total}/${meta} — não achou mais monstros no mapa`); return false; }
        const ang = Math.random() * Math.PI * 2;
        const pt = boss ? { x: boss.x * 20, y: boss.y * 20 + 40, ponto: true } : { x: eu.lx + Math.cos(ang) * 900, y: eu.ly + Math.sin(ang) * 900, ponto: true };
        status(c, `Monstros ${k.total}/${meta}: procurando ${falta.b && boss ? 'o chefão' : 'monstros'}…`);
        cz.iniciarMovimento(pt); await esperarParar(cz, 20000); continue;
      }
      const [key, v] = alvo; const cl = classeMob(v); const nome = v.dado.tempInfo ? v.dado.tempInfo.MapPhysicsTempName : 'monstro';
      status(c, `Monstros ${k.total}/${meta}: indo até ${nome}`);
      cz.iniciarMovimento({ x: v.dado.x, y: v.dado.y + 40, ponto: true });
      await esperarParar(cz, 30000);
      if (cena(j) !== 'cidade') continue;
      if (Math.hypot(v.dado.x - cz.proprio.lx, v.dado.y + 40 - cz.proprio.ly) > 140) { ruins.add(key); continue; }   // não chegou (caminho bloqueado)
      const antes = contagemMobs(c, cz);
      status(c, `Monstros ${k.total}/${meta}: atacando ${nome}`);
      cz.enviarAtaque(v.dado.info.posX, v.dado.info.posY);
      if (!await esperaCena(j, 'batalha', 8000)) { ruins.add(key); continue; }
      await esperaCena(j, 'cidade', 300000); await dorme(2000);
      const cz2 = j.cena; try { cz2._pedirChefes(); } catch (_) {} await dorme(1500);
      const depois = contagemMobs(c, cz2), v2 = cz2.monstros && cz2.monstros.get(key);
      const venceu = (depois.n + depois.e + depois.b) > (antes.n + antes.e + antes.b) || !v2 || v2.destroyed || (v2.dado.info.state | 0) !== 1;
      if (venceu) { somarMob(c, cl); passeios = 0; }
      else { ruins.add(key); if (++derrotas >= 3) { status(c, `Monstros: perdeu ${derrotas} lutas — parando (${contagemMobs(c, cz2).total}/${meta})`); return false; } }
    }
    return false;
  }
  async function esperarParar(cz, ms) {
    const t0 = Date.now(); let ult = '', desde = Date.now();
    while (Date.now() - t0 < ms) {
      if (!cz.proprio || cz.raiz.destroyed || cz.jogo.cena !== cz) return;
      const p = Math.round(cz.proprio.lx) + ',' + Math.round(cz.proprio.ly);
      if (p !== ult) { ult = p; desde = Date.now(); } else if (Date.now() - desde > 1500) return;
      await dorme(300);
    }
  }

  // ---------- Campanha (varredura automática) ----------
  // 8528 (1,1,cid,n) inicia · (1,2,…,payType) acelera · (1,3) pede resultado · (1,4) fecha. 20 de energia por rodada.
  const cfg = Object.assign({ campanha: 1101, fps: 60, lutaRapida: false, protetor: false, autoLuta: true, chefeModo: 'auto', chefeTeclas: '', chefeTeclasPet: '', chefeAntesDespertar: '4', chefeRenascer: false, estiloCritico: 'vermelho', danoNormalClassico: false, contribuicaoOuro: 0, particulas: true, dividirPvp: true, memoriaEquipe: true, campoPoupar: true, campoZerado: true, qualidadeCel: 'auto', qualidadeAuto: 'alta', atualizarAoAbrir: true, gloriaDif: 2, natalSempre: false, menuNomes: true, progressoTitulo: true, menuSomeLuta: true, reconectar: true, aberturaPvp: true, aberturaTeclas: 'z, 4', planosTipo: 'medio', planosElite: true, natalIdas: 2, pvpUmaPorVez: true, multiMapa: 'auto', multiRepetirMapa: 'auto', multiVezes: 0, fazendaAmigos: true, fazendaCuidar: true, pvpAuto: false, planosDominarAntes: true, planosMax: 6, arredoresModo: 'astrolabio', pilotoLigado: false, arredoresMobs: true, arredoresMobsMeta: 10 },
    JSON.parse(localStorage.getItem('painelLR_cfg') || '{}'));
  const salvarCfg = () => localStorage.setItem('painelLR_cfg', JSON.stringify(cfg));
  // Configurações por conta: cada conta pode sobrescrever estas chaves; o que não tiver valor próprio usa o padrão (cfg).
  const POR_CONTA = new Set(['campanha', 'protetor', 'autoLuta', 'chefeModo', 'chefeTeclas', 'chefeTeclasPet', 'chefeAntesDespertar', 'chefeRenascer', 'contribuicaoOuro', 'aberturaPvp', 'aberturaTeclas', 'planosTipo', 'planosElite', 'planosDominarAntes', 'planosMax', 'fazendaAmigos', 'fazendaCuidar', 'fps', 'reconectar', 'dividirPvp', 'pvpAuto', 'natalIdas', 'multiMapa', 'multiRepetirMapa', 'multiVezes', 'arredoresModo', 'arredoresMobs', 'arredoresMobsMeta', 'gloriaDif']);
  cfg.porConta = cfg.porConta || {};
  const idDe = c => c == null ? null : typeof c === 'object' ? (c.id != null ? c.id : c.jogador && c.jogador.id) : c;
  function cc(c, k) {   // valor da configuração k para a conta c (objeto conta, jogo ou id)
    const id = idDe(c); const p = id != null && cfg.porConta[id];
    return p && POR_CONTA.has(k) && Object.prototype.hasOwnProperty.call(p, k) ? p[k] : cfg[k];
  }
  let editConta = null;   // conta sendo editada no painel (null = padrão para todas)
  async function modMopup(j, frame) {
    const w = frame.contentWindow;
    if (!frame.__mopMod || frame.__mopDoc !== w.document) { const d = w.document; frame.__mopMod = await lrMod(w, 'ui/janelas/mopup.js'); frame.__mopDoc = d; }
    return frame.__mopMod;
  }
  const temContratoElfo = j => { const e = j.eventos1; return !!(e && e.config && e.config.KING_CONTRACT && e.temReiAtivo && e.temReiAtivo(4)); };
  async function loopCampanha(c, ativo) {
    const j = c.jogo; const mop = await modMopup(j, c.frame); const cid = +cc(c, 'campanha');
    const tpl = j.salas.campanhas.template(cid);
    const nomeCamp = tpl ? tpl.CampaignName : ('#' + cid);
    const envia = (...a) => mop.enviarVarredura(j, ...a);
    const resposta = () => j.socket.esperar(4425, 10000).catch(() => null);
    if (!ativo()) return;
    const energia = j.jogador.fadiga | 0;
    const n = Math.floor(energia / 20);
    if (n <= 0 && !j.mopup.isMopup) { status(c, 'Sem energia para varrer'); return; }
    if (!j.mopup.isMopup) {
      if (cena(j) === 'sala') { j.salas.sair(); await dorme(1500); }
      status(c, `Iniciando ${n}× ${nomeCamp}`);
      const r = resposta(); envia(1, 1, cid, n, 0, 1, false, false);
      const pk = await r; const st = pk ? pk.msg.int(2) : 0;
      if (st !== 1) { status(c, `Não iniciou (código ${st}) — campanha liberada para essa conta?`); return; }
    }
    await dorme(1500);
    const gratis = temContratoElfo(j);
    status(c, gratis ? 'Acelerando (contrato dos elfos)' : 'Acelerando com diamantes vinculados');
    const r2 = resposta(); envia(1, 2, cid, 0, 0, 1, false, false, gratis ? 1 : 0); await r2;
    let t0 = Date.now();
    while (ativo() && !j.mopup.mopupEnd && Date.now() - t0 < 4 * 3600e3) {   // sem aceleração: espera o tempo normal
      status(c, 'Varredura em andamento…'); await dorme(30000);
      envia(1, 3, cid);
    }
    placar(c).v = (j.mopup.resultInfoList || []).length;
    envia(1, 4, cid); await dorme(1200);
    try { j._fecharJanela('mopup'); } catch (_) {}
    status(c, `Concluída: ${placar(c).v} rodadas em ${nomeCamp} · energia ${j.jogador.fadiga | 0}`);
  }

  // ---------- FPS / velocidade ----------
  const FPS_MAX = 90, FPS_EXTRAS = [25, 45, 60, 90];   // padrão 60; o 90 está em teste e só vale para quem escolher
  // ajuste antigo de 90 ou 120 não volta sozinho: fica em 60 até a pessoa escolher o 90
  if (!cfg.fps90Teste) { if (+cfg.fps > 60) cfg.fps = 60; for (const p of Object.values(cfg.porConta)) if (p && +p.fps > 60) p.fps = 60; cfg.fps90Teste = 1; salvarCfg(); }
  const fpsDe = id => Math.min(FPS_MAX, Math.max(25, +cc(id, 'fps') || 60));
  const idDoFrame = f => { try { const j = jogoSync(f); return j && j.jogador ? j.jogador.id : null; } catch (_) { return null; } };
  async function modFps(frame) {
    const w = frame.contentWindow;
    // o jogo recarrega dentro da mesma aba (no celular, ao voltar de outro aplicativo): o módulo guardado seria o da página antiga
    if (!frame.__fpsMod || frame.__fpsDoc !== w.document) { const d = w.document, m = await lrMod(w, 'app/fps.js'); if (w.document !== d) throw new Error('recarregou'); frame.__fpsMod = m; frame.__fpsDoc = d; }
    return frame.__fpsMod;
  }
  let fpsVisto = false;
  async function aplicarVelocidade() {
    try { const v = localStorage.getItem('lr_fps'), mudou = fpsVisto && v && v !== '60 '; fpsVisto = true; localStorage.setItem('lr_fps', '60 '); if (mudou) { definirFps(v); return; } } catch (_) {}
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const m = await modFps(f); if (!m.OPCOES_FPS) continue;
        for (const n of FPS_EXTRAS) if (!m.OPCOES_FPS.includes(n)) m.OPCOES_FPS.push(n);
        const alvoFps = fpsDe(idDoFrame(f)); if (m.lerFps() !== alvoFps) m.aplicarFps(alvoFps, false);   // não salva: o jogo só aceita 25/45/60 ao recarregar
        const S = f.contentWindow.Laya && f.contentWindow.Laya.Stage;   // celular: confere o limite que o desenho usa de verdade
        if (NO_CELULAR && f.offsetWidth > 0 && S && !S.lrSoSeMudou && S.lrMinMs > 1000 / alvoFps + 0.5) S.lrMinMs = 1000 / alvoFps;
        if (cfg.lutaRapida) { const j = jogoSync(f); if (j && cena(j) === 'batalha') m.travarVelocidadeLuta(false); }
      } catch (_) {}
    }
  }
  // escolher um FPS em qualquer lugar vale para todas as contas (depois dá para ajustar uma só nas Configurações)
  function definirFps(n) {
    n = Math.min(FPS_MAX, Math.max(25, +n || 60)); cfg.fps = n;
    for (const id of Object.keys(cfg.porConta)) if (cfg.porConta[id]) delete cfg.porConta[id].fps;
    salvarCfg(); Object.assign(medida, { l: [], base: 0, espera: 0, parou: false }); aplicarVelocidade(); pintarFps(); renderizar(); toast('FPS do jogo: ' + n + ', em todas as contas.');
  }
  const contaVisivel = () => { const f = [...document.querySelectorAll('iframe')].find(x => x.offsetWidth > 0); return f ? idDoFrame(f) : null; };
  function pintarFps() {   // o menu do jogo só oferece 25/45/60: mostra as opções do launcher e marca a que vale
    const seg = document.querySelector('#lr-lado .fpsl .lr-seg'); if (!seg) return;
    const atual = fpsDe(contaVisivel()); if (seg.dataset.coyote === String(atual)) return;
    seg.dataset.coyote = atual; const l = (parseFloat(seg.style.width) - 6) / FPS_EXTRAS.length;
    seg.innerHTML = FPS_EXTRAS.map((n, i) => '<div class="op' + (n === atual ? ' on' : '') + '" data-n="fps" data-v="' + n + '" style="left:' + Math.floor(3 + i * l) + 'px;top:3px;width:' + Math.floor(l) + 'px;height:38px;line-height:38px;text-align:center;font-size:13px">' + n + (n > 60 ? '<small style="position:absolute;left:0;right:0;bottom:1px;font-size:9px;line-height:10px;pointer-events:none">teste</small>' : '') + '</div>').join('');
    const leg = seg.parentElement.lastElementChild; if (leg && leg !== seg) { escrever(leg, 'FPS em todas as contas'); }
  }
  function escrever(e, txt) {   // o jogo põe cada letra em um <i> com posição própria: usa a posição da primeira e escreve o texto inteiro
    const i = e.querySelector('i'); if (!i) { e.textContent = txt; return; }
    const n = i.cloneNode(false); n.textContent = txt; n.style.whiteSpace = 'pre'; n.style.width = 'auto'; e.replaceChildren(n);
  }
  function renomear() {   // só o rótulo exato do menu e o título da página
    for (const raiz of [document.getElementById('lr-lado'), document.getElementById('lr-conteudo')]) {
      if (!raiz) continue; for (const g of raiz.querySelectorAll('.lr-g')) if (g.textContent === 'Changelog') escrever(g, 'Patch Notes');
      const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT); let t;
      while ((t = w.nextNode())) if (t.nodeValue.trim() === 'Changelog') t.nodeValue = 'Patch Notes';
    }
  }
  {
    const lado = document.getElementById('lr-lado'), meio = document.getElementById('lr-conteudo');
    if (lado) {
      lado.addEventListener('click', e => { const b = e.target.closest('[data-n="fps"]'); if (b) definirFps(b.dataset.v); }, true);
      new MutationObserver(() => { pintarFps(); renomear(); }).observe(lado, { childList: true });
    }
    if (meio) new MutationObserver(renomear).observe(meio, { childList: true, subtree: true });
    setTimeout(() => { pintarFps(); renomear(); }, 0);
  }
  setInterval(() => { aplicarVelocidade(); pintarFps(); }, 1500);
  setInterval(() => { for (const f of document.querySelectorAll('iframe')) { try { const d = f.contentDocument; if (d && d.head && !d.getElementById('coyote-girar')) { const s = d.createElement('style'); s.id = 'coyote-girar'; s.textContent = 'html.jogo #girar,#girar{display:none !important}'; d.head.appendChild(s); } } catch (_) {} } }, 400);

  // Lutas: abertura de Arena/Coliseu (ex.: runa Z → habilidade 4) e depois liga o "Auto".
  // Sem o Auto o personagem só usa ataque básico. Vale para todas as contas e todas as lutas.
  const TECLA_SLOT = { q: 6, e: 7, r: 8, f: 9, z: 10, x: 11 };
  function itemDaTecla(hud, k) {
    if (!hud) return null;
    if (/^[1-5]$/.test(k)) { const vis = hud.petCont && hud.petCont.visible ? hud.petItens : (hud.heroiItens || []).slice(0, 5); return vis[+k - 1] || null; }
    return TECLA_SLOT[k] ? hud.itemPorNum(TECLA_SLOT[k]) : null;
  }
  // runa não usa 'habilitado'; a vez do jogador é vista pelas habilidades normais da barra
  const modoPet = hud => !!(hud && hud.petCont && hud.petCont.visible);
  const minhaVez = hud => !!(hud && ((modoPet(hud) ? hud.petItens : hud.heroiItens) || []).some(x => x && x.habilitado));
  const pronto = (it, hud) => it && it.visible !== false && it._data && !it.emCd && !it.trancado && (it.runa ? minhaVez(hud) : it.habilitado);
  // a luta veio do mapa do chefão mundial (mapas 5000–5100)?
  function lutaDeChefe(j) { try { const a = j.cenaCeu; const m = a && a.raiz && a.raiz.name === 'campanha' ? +a.mapaId || 0 : 0; return m >= 5000 && m <= 5100; } catch (_) { return false; } }
  const teclasDe = txt => String(txt || '').toLowerCase().split(/[\s,>]+/).filter(Boolean);
  function rotacaoChefe(j, c) {
    if (c.auto) c.definirAuto(false);
    const pet = modoPet(c.hud);
    const seq = teclasDe(cc(j.jogador.id, pet ? 'chefeTeclasPet' : 'chefeTeclas')); if (!seq.length) return;
    const r = c.__lrRot || (c.__lrRot = { i: 0, ult: 0, pet });
    if (r.pet !== pet) { r.pet = pet; r.i = 0; }              // virou pet (ou voltou): começa a outra sequência do início
    if (!c.liberada || Date.now() - r.ult < 1200 || !minhaVez(c.hud)) return;
    // Despertar cheio (3000) e ainda no personagem: primeiro as teclas de "antes do despertar" (ex.: 4), depois desperta → vira pet
    const heroi = c.modelo && c.modelo.selfHero;
    if (!pet && heroi && (+heroi.awaken || 0) >= 3000 && !heroi.transformado && typeof c.clicarDespertar === 'function') {
      const antes = teclasDe(cc(j.jogador.id, 'chefeAntesDespertar'));
      r.antes = r.antes || 0;
      while (r.antes < antes.length) {
        const it = itemDaTecla(c.hud, antes[r.antes++]);
        if (pronto(it, c.hud)) { it._clique(null); r.ult = Date.now(); console.info('[painelLR] chefão: antes do despertar', antes[r.antes - 1]); return; }
      }
      if (c.clicarDespertar()) { r.ult = Date.now(); r.antes = 0; console.info('[painelLR] chefão: despertou', j.jogador.apelido); }
      return;
    }
    if (pet) r.antes = 0;
    for (let n = 0; n < seq.length; n++) {                     // próxima tecla pronta da sequência (pula as em recarga)
      const idx = (r.i + n) % seq.length; const it = itemDaTecla(c.hud, seq[idx]);
      if (pronto(it, c.hud)) { it._clique(null); r.ult = Date.now(); r.i = (idx + 1) % seq.length; return; }
    }
  }
  // Ressuscitar na hora no chefão = botão "Batalhar" + "não alertar mais" + OK (paga com diamantes/vinculados) e volta ao chefão
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); if (!j || !j.jogador || !cc(j.jogador.id, 'chefeRenascer')) continue; const cn = j && j.cena; const ev = cn && cn.evento; const r = ev && ev.renascer;
        if (!cn || !cn.raiz || cn.raiz.name !== 'campanha' || !r || r.destroyed || typeof r._enviar !== 'function') continue;
        const p = cn.proprio; if (!p || p.estado !== 1) continue;            // só quando morreu
        if (Date.now() - (ev.__lrPago || 0) < 6000) continue;
        const g = j.jogador; if ((+g.diamantes || 0) + (+g.diamantesVinculados || 0) < (r._luta || 3)) continue;
        ev.__lrPago = Date.now();
        r._enviar(true);
        setTimeout(() => { try { if (cn.raiz && !cn.raiz.destroyed) ev.irAoChefe(); } catch (_) {} }, 1500);
        console.info('[painelLR] chefão: ressuscitou na hora', g.apelido);
      } catch (_) {}
    }
  }, 1000);
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); const c = j && j.cena;
        if (!c || !c.raiz || c.raiz.name !== 'batalha' || c.acabou) continue;
        const pvp = (c.prep && c.prep.battleType === 10) || lutaDeCampo(j);   // salas de Arena/Coliseu e campo de batalha
        const idc = j.jogador && j.jogador.id;
        if (pvp && !(lutaDeCampo(j) ? campoLigado(idc) : pvpLigado(idc))) {   // Arena, Coliseu ou Campo de Batalha sem o bot iniciado: a luta é toda do jogador
          if (!c.__lrCampoLivre) { c.__lrCampoLivre = true; if (c.auto && !c.__lrAutoVisto) c.definirAuto(false); }   // a luta pode nascer no Auto (o servidor guarda o modo): solta uma vez só
          continue;
        }
        const seq = String(cc(idc, 'aberturaTeclas') || '').toLowerCase().split(/[\s,>]+/).filter(Boolean);
        if (pvp && cc(idc, 'aberturaPvp') !== false && seq.length) {
          const ab = c.__lrAbertura || (c.__lrAbertura = { i: 0, t0: Date.now(), ult: 0 });
          if (ab.i < seq.length && Date.now() - ab.t0 < 30000) {
            if (c.auto) c.definirAuto(false);                       // abertura manual primeiro
            if (!c.liberada || Date.now() - ab.ult < 1200) continue;
            const it = itemDaTecla(c.hud, seq[ab.i]);
            if (!it) { ab.i++; continue; }                          // tecla sem nada: pula
            if (pronto(it, c.hud)) { it._clique(null); ab.ult = Date.now(); ab.i++; console.info('[painelLR] abertura:', seq[ab.i - 1], j.jogador && j.jogador.apelido); }
            continue;
          }
        }
        // Chefão Global com sequência de skills (sem Auto): uma sequência no modo personagem e outra no modo pet
        if (lutaDeChefe(j) && cc(idc, 'chefeModo') === 'rotacao') { rotacaoChefe(j, c); continue; }
        if (c.auto) { c.__lrAutoVisto = true; continue; }
        if (cc(idc, 'autoLuta') === false || c.__lrAutoVisto) continue;   // já esteve ligado nesta luta: foi desligado na mão, não religa
        if (typeof c.definirAuto === 'function' && (!c.permiteAuto || c.permiteAuto())) { c.definirAuto(true); console.info('[painelLR] Auto ligado na luta', j.jogador && j.jogador.apelido); }
      } catch (_) {}
    }
  }, 400);
  // =====================================================================
  // Visual ao vivo: troca a textura do castelo e das batalhas direto na memória do jogo
  // (sem recarregar a aba, sem relogar). Roda para todas as contas abertas.
  // =====================================================================
  const CAST_URL = n => `/h5/assets/conv/ui/zh_cn/swf/castlemap1.swf_${n}.webp?lrprev=1`;
  const BAT_URL = n => `/h5/assets/conv/sceneIma/${n}/map${n}.swf_0.webp?lrprev=1`;
  function hsv(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dd = mx - mn; let h = 0; if (dd) { if (mx === r) h = ((g - b) / dd + 6) % 6; else if (mx === g) h = (b - r) / dd + 2; else h = (r - g) / dd + 4; h *= 60; } return [h, mx ? dd / mx : 0, mx / 255]; }
  function rgb(h, s, v) { h = ((h % 360) + 360) % 360 / 60; const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f)); const m = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6]; return [m[0] * 255, m[1] * 255, m[2] * 255]; }
  const cl = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const verde = (h, s) => h > 52 && h < 175 && s > 0.16;
  const azul = (h, s) => h >= 175 && h < 240 && s > 0.12;
  function mistura(d, i, o, k) { d[i] = d[i] * (1 - k) + o[0] * k; d[i + 1] = d[i + 1] * (1 - k) + o[1] * k; d[i + 2] = d[i + 2] * (1 - k) + o[2] * k; }
  // cada tema recolore a vegetação (verde) e o céu/névoa (azul), sem mexer nos prédios
  const FILTROS = {
    sakura(d) { for (let i = 0; i < d.length; i += 4) { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
      if (verde(h, s)) mistura(d, i, rgb(334 + (h - 100) * 0.12, s * 0.74, cl(v * 0.8 + 0.22)), Math.min(1, (s - 0.16) / 0.15));
      else if (azul(h, s)) { const o = rgb(h + 70, s * 0.55, cl(v * 1.03)); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; } } },
    outono(d) { for (let i = 0; i < d.length; i += 4) { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
      if (verde(h, s)) mistura(d, i, rgb(26 + (h - 52) * 0.2, cl(s * 1.15), cl(v * 0.97 + 0.08)), Math.min(1, (s - 0.16) / 0.15));
      else if (azul(h, s)) { const o = rgb(h - 165, s * 0.42, v); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; } } },
    noite(d) { for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; const [h, s, v] = hsv(r, g, b);
      const luz = (h < 62 && s > 0.35 && v > 0.62) || (h >= 180 && h < 215 && s > 0.45 && v > 0.75);
      if (luz) { d[i] = Math.min(255, r * 1.12); d[i + 1] = Math.min(255, g * 1.08); d[i + 2] = Math.min(255, b * 1.02); }
      else { const l = r * 0.3 + g * 0.59 + b * 0.11; d[i] = l * 0.22 + r * 0.12; d[i + 1] = l * 0.3 + g * 0.14; d[i + 2] = l * 0.52 + b * 0.25; } } },
    mistico(d) { for (let i = 0; i < d.length; i += 4) { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
      if (s > 0.12) { const vd = h > 52 && h < 175; const o = rgb(vd ? 272 + (h - 100) * 0.2 : azul(h, s) ? 200 : h, s * (vd ? 0.9 : 1), v); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; } } },
  };
  const TEMAS_CASTELO = [
    ['padrao', 'Padrão'], ['sakura', 'Cerejeira'], ['inverno', 'Inverno'], ['outono', 'Outono'], ['noite', 'Noite'], ['mistico', 'Místico'], ['proprio', 'Sua imagem'],
  ];
  const carregarImg = src => new Promise((ok, erro) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => erro(new Error('imagem não carregou')); i.src = src; });
  const cacheCastelo = new Map();
  function fonteCastelo(tema, escala = 1) {
    const k = tema + '@' + escala;
    if (!cacheCastelo.has(k)) cacheCastelo.set(k, (async () => {
      let src = CAST_URL(tema === 'inverno' ? 1 : 0);
      if (tema === 'proprio') { const t = APP && APP.temas()['castelo:proprio']; if (!t) throw new Error('sem imagem'); src = 'lrtema://img/' + encodeURIComponent(t); }
      const img = await carregarImg(src);
      const c = document.createElement('canvas'); c.width = Math.round(1596 * escala); c.height = Math.round(1009 * escala);
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
      if (FILTROS[tema]) { const id = g.getImageData(0, 0, c.width, c.height); FILTROS[tema](id.data); g.putImageData(id, 0, 0); }
      return c;
    })().catch(e => { cacheCastelo.delete(k); throw e; }));
    return cacheCastelo.get(k);
  }
  const cacheBatalha = new Map();
  const fonteBatalha = n => { if (!cacheBatalha.has(n)) cacheBatalha.set(n, carregarImg(BAT_URL(n)).catch(e => { cacheBatalha.delete(n); throw e; })); return cacheBatalha.get(n); };

  function lerVisual() {
    try { if (APP && APP.visualCfg) return APP.visualCfg(); } catch (_) {}
    try { return JSON.parse(localStorage.painelLR_vis || '{}'); } catch (_) { return {}; }
  }
  // Fundo da sala de espera (Arena e Coliseu): 0 = original · 'arena' · 'coliseu' · 1 a 17 = cenário de luta · 'proprio'.
  // Fica no localStorage porque o launcher instalado só devolve castelo e batalha.
  const SALA_URL = n => `/h5/assets/conv/ui/zh_cn/swf/baseroom.swf_${n}.webp?lrprev=1`;
  const SALA_FUNDOS = [['asset.baseroom.enterRoomBG', 1], ['asset.baseroom.coliseuRoomBG', 2]];
  let VIS = Object.assign({ castelo: 'padrao', batalha: 0 }, lerVisual());
  try { VIS.sala = JSON.parse(localStorage.painelLR_sala || '0'); } catch (_) { VIS.sala = 0; }
  // Só olha o que o jogo JÁ carregou: fabrica.simbolo() mandaria baixar o fundo que não está em uso (uns 6 a 8 MB de vídeo por conta).
  function texturaCarregada(j, nome) {
    const arq = j.fabrica && j.fabrica.indice && j.fabrica.indice.get(nome); if (!arq || arq.destruido) return null;
    const q = arq.simbolos && arq.simbolos.get(nome); return (q && q.texturas && q.texturas[0]) || null;
  }
  // ---------- fundos temáticos da sala: pintados sobre a arte do próprio jogo, uma vez só (imagem parada) ----------
  // [nome, cenário de base ('s1'/'s2' = salas do jogo), pintura(ferramentas)]
  const TEMAS_SALA = {
    inferno: ['Trono de Brasas', 's2', t => {
      t.cor('multiply', ['#6b3a4a', '#d9a090', '#c58070']); t.luz('screen', 1330, 210, 620, '#ff7a1a', .6); t.luz('color-dodge', 1330, 330, 420, '#ff5a10', .35);
      t.nevoa('#ff5a20', .62, .16); t.vinheta('#140003', .75); }],
    dragao: ['Covil do Dragão', 14, t => {
      t.cor('multiply', ['#7fd0cc', '#9fdccb', '#7fb8a0']); t.cor('soft-light', ['#3fd8d0', '#2fa89a', '#1f6a58']); t.luz('screen', 800, 200, 620, '#19d8c0', .4);
      t.nevoa('#7fffe8', .52, .12); t.vinheta('#001416', .6); }],
    torneio: ['Torneio Medieval', 7, t => {
      t.cor('soft-light', ['#ffe0b0', '#ffd8a0', '#e8d090']); t.luz('screen', 300, 60, 900, '#ffd9a0', .4);
      t.tenda(300, 640, 300, '#b01c22', '#f3e6cc'); t.tenda(1690, 640, 300, '#1f478f', '#f3e6cc'); t.tenda(650, 585, 190, '#d29a22', '#f3e6cc'); t.tenda(1340, 585, 190, '#2f7a3a', '#f3e6cc'); t.cerca(655); t.vinheta('#1a1400', .45); }],
    pato: ['Pato Gigante de Férias', 12, t => {
      t.cor('soft-light', ['#7fd0ff', '#ffe0b0', '#ffd890']); t.pato(1010, 560, 1.5); t.guardasol(330, 800, 1.25); t.bola(1600, 830, 62); t.cadeira(470, 830); t.vinheta('#3a2400', .3); }],
    almas: ['Templo das Almas', 10, t => {
      t.cor('soft-light', ['#30ff90', '#20c070', '#0a4030']); t.cor('multiply', ['#8fe0b0', '#a0e0b8', '#80b090']); t.portal(990, 300, 210, '#3dff9a'); t.luz('screen', 990, 640, 800, '#1fd880', .35); t.nevoa('#7fffb8', .56, .2); t.vinheta('#000f08', .75); }],
    neon: ['Rua de Neon', 7, t => { t.cidade(); t.vinheta('#04000c', .6); }],
  };
  function pintarSala(id, img, escala = 1) {
    const W = 1980, H = 1020, c = document.createElement('canvas'); c.width = Math.round(W * escala); c.height = Math.round(H * escala);
    const g = c.getContext('2d'); g.scale(escala, escala);
    const e = Math.max(W / img.width, H / img.height); g.drawImage(img, (W - img.width * e) / 2, H - img.height * e, img.width * e, img.height * e);
    let semente = 7; const r = () => (semente = (semente * 16807) % 2147483647) / 2147483647;   // sorteio fixo: a imagem sai sempre igual
    const com = (modo, alfa, f) => { g.save(); g.globalCompositeOperation = modo; g.globalAlpha = alfa; f(); g.restore(); };
    const transp = cor => cor + '00';
    const radial = (x, y, raio, cor) => { const gr = g.createRadialGradient(x, y, 0, x, y, raio); gr.addColorStop(0, cor); gr.addColorStop(.35, cor + '80'); gr.addColorStop(1, transp(cor)); return gr; };
    const t = {
      cor(modo, cores) { com(modo, 1, () => { const gr = g.createLinearGradient(0, 0, 0, H); cores.forEach((x, i) => gr.addColorStop(i / (cores.length - 1), x)); g.fillStyle = gr; g.fillRect(0, 0, W, H); }); },
      luz(modo, x, y, raio, cor, alfa) { com(modo, alfa, () => { g.fillStyle = radial(x, y, raio, cor); g.fillRect(0, 0, W, H); }); },
      vinheta(cor, alfa) { com('source-over', alfa, () => { const gr = g.createRadialGradient(W / 2, H * .55, H * .55, W / 2, H * .55, W * .62); gr.addColorStop(0, transp(cor)); gr.addColorStop(1, cor); g.fillStyle = gr; g.fillRect(0, 0, W, H); }); },
      lua(x, y, raio, cor, halo) {
        com('screen', .8, () => { g.fillStyle = radial(x, y, raio * 5, halo); g.fillRect(0, 0, W, H); });
        com('source-over', 1, () => { const gr = g.createRadialGradient(x - raio * .3, y - raio * .3, raio * .1, x, y, raio); gr.addColorStop(0, '#ffffff'); gr.addColorStop(.7, cor); gr.addColorStop(1, '#d9d2c0'); g.shadowColor = cor; g.shadowBlur = 40 * escala; g.fillStyle = gr; g.beginPath(); g.arc(x, y, raio, 0, 7); g.fill(); g.shadowBlur = 0; g.clip();
          for (const [a, b, s] of [[-.35, -.2, .28], [.25, -.4, .16], [.3, .25, .3], [-.2, .45, .2], [.02, .05, .13], [-.62, .2, .14]]) { const q = g.createRadialGradient(x + a * raio, y + b * raio, 0, x + a * raio, y + b * raio, s * raio); q.addColorStop(0, 'rgba(150,145,140,.24)'); q.addColorStop(.7, 'rgba(150,145,140,.13)'); q.addColorStop(1, 'rgba(150,145,140,0)'); g.fillStyle = q; g.beginPath(); g.arc(x + a * raio, y + b * raio, s * raio, 0, 7); g.fill(); } });
      },
      nevoa(cor, alt, alfa) { com('screen', alfa, () => { for (let i = 0; i < 26; i++) { const x = r() * W, y = H * alt + (r() - .5) * 260, w = 220 + r() * 420; g.save(); g.translate(x, y); g.scale(1, .3); g.fillStyle = radial(0, 0, w, cor); g.globalAlpha = alfa * (.4 + r() * .6); g.fillRect(-w, -w, 2 * w, 2 * w); g.restore(); } }); },
      raios(x, y, cor, alfa) { com('screen', alfa, () => { for (let i = 0; i < 9; i++) { const a = 1.57 + (i - 4) * .2 + (r() - .5) * .1, w = .025 + r() * .05, d = 1300, gr = g.createRadialGradient(x, y, 80, x, y, d); gr.addColorStop(0, cor); gr.addColorStop(1, transp(cor)); g.fillStyle = gr; g.globalAlpha = alfa * (.5 + r() * .5); g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a - w) * d, y + Math.sin(a - w) * d); g.lineTo(x + Math.cos(a + w) * d, y + Math.sin(a + w) * d); g.fill(); } }); },
      fumaca(cor, alt, alfa) { com('source-over', 1, () => { for (let i = 0; i < 46; i++) { const x = r() * W, y = H * alt + (r() - .5) * 300, w = 120 + r() * 260; g.save(); g.translate(x, y); g.rotate((r() - .5) * .8); g.scale(1, .42); g.fillStyle = radial(0, 0, w, cor); g.globalAlpha = alfa * (.25 + r() * .5); g.fillRect(-w, -w, 2 * w, 2 * w); g.restore(); } }); },
      plateia() { com('source-over', 1, () => { for (let f = 0; f < 4; f++) for (let x = -10; x < W + 10; x += 15 + r() * 9) { const y = 262 + f * 17 + Math.pow((x - W / 2) / W, 2) * -40, s = 7.5 + r() * 2.5; g.globalAlpha = .82; g.fillStyle = ['#3a2416', '#4a2f1c', '#5a2018', '#2c2a34', '#5c4524'][Math.floor(r() * 5)]; g.beginPath(); g.ellipse(x, y + 13, s * 1.15, 12, 0, 0, 7); g.fill(); g.fillStyle = ['#a8764e', '#8a5c3a', '#c09066'][Math.floor(r() * 3)]; g.beginPath(); g.arc(x, y, s * .62, 0, 7); g.fill(); if (r() < .22) { g.strokeStyle = '#8a5c3a'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(x + 5, y + 9); g.lineTo(x + 9 + r() * 5, y - 13); g.stroke(); } } }); },
      estandartes(pts, cores) { pts.forEach(([x, y], i) => com('source-over', .96, () => { const w = 118, h = 330, k = cores[i % cores.length]; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 18 * escala; g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y); g.lineTo(x + w / 2, y + h - 50); g.lineTo(x, y + h); g.lineTo(x - w / 2, y + h - 50); g.closePath(); g.fillStyle = k; g.fill(); g.shadowBlur = 0; g.clip();
        for (let q = 0; q < 6; q++) { const gx = x - w / 2 + q * w / 5; const gr = g.createLinearGradient(gx - 12, 0, gx + 12, 0); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(.5, q % 2 ? 'rgba(0,0,0,.32)' : 'rgba(255,220,170,.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(gx - 12, y, 24, h); }
        g.strokeStyle = '#d8a83c'; g.lineWidth = 8; g.beginPath(); g.moveTo(x - w / 2 + 5, y); g.lineTo(x - w / 2 + 5, y + h - 53); g.lineTo(x, y + h - 7); g.lineTo(x + w / 2 - 5, y + h - 53); g.lineTo(x + w / 2 - 5, y); g.stroke();
        g.fillStyle = '#e2b54a'; g.strokeStyle = '#e2b54a'; g.lineWidth = 7; g.save(); g.translate(x, y + 150); for (const s of [-1, 1]) { g.save(); g.rotate(s * .62); g.fillRect(-4, -62, 8, 100); g.fillRect(-19, 34, 38, 7); g.fillRect(-3.5, 40, 7, 22); g.beginPath(); g.moveTo(-4, -62); g.lineTo(0, -76); g.lineTo(4, -62); g.fill(); g.restore(); } g.restore(); })); },
      tenda(x, y, w, a, b) { com('source-over', 1, () => { const h = w * .52, t0 = y - h - w * .5; g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(x, y + 4, w * .62, w * .07, 0, 0, 7); g.fill();
        const n = 10; for (let i = 0; i < n; i++) { const p = k => Math.sin((k / n - .5) * Math.PI) * .5, x1 = p(i), x2 = p(i + 1); g.fillStyle = i % 2 ? a : b; g.beginPath(); g.moveTo(x + x1 * w * .92, y - h); g.lineTo(x + x2 * w * .92, y - h); g.lineTo(x + x2 * w, y); g.lineTo(x + x1 * w, y); g.fill(); g.beginPath(); g.moveTo(x, t0); g.quadraticCurveTo(x + x1 * w * .42, y - h * 1.32, x + x1 * w * 1.08, y - h); g.lineTo(x + x2 * w * 1.08, y - h); g.quadraticCurveTo(x + x2 * w * .42, y - h * 1.32, x, t0); g.fill();
          g.fillStyle = i % 2 ? b : a; const m = (x1 + x2) / 2; g.beginPath(); g.moveTo(x + x1 * w * 1.08, y - h - 1); g.lineTo(x + x2 * w * 1.08, y - h - 1); g.lineTo(x + m * w * 1.08, y - h + w * .075); g.fill(); }
        const s = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0); s.addColorStop(0, 'rgba(255,230,180,.16)'); s.addColorStop(.35, 'rgba(0,0,0,0)'); s.addColorStop(1, 'rgba(10,0,20,.62)'); g.fillStyle = s; g.beginPath(); g.moveTo(x, t0); g.quadraticCurveTo(x + w * .21, y - h * 1.32, x + w * .54, y - h); g.lineTo(x + w * .5, y); g.lineTo(x - w * .5, y); g.lineTo(x - w * .54, y - h); g.quadraticCurveTo(x - w * .21, y - h * 1.32, x, t0); g.fill();
        g.fillStyle = '#1a0f0c'; g.beginPath(); g.moveTo(x, y - h * .86); g.quadraticCurveTo(x + w * .04, y - h * .3, x + w * .12, y); g.lineTo(x - w * .12, y); g.quadraticCurveTo(x - w * .04, y - h * .3, x, y - h * .86); g.fill();
        g.strokeStyle = '#4a3420'; g.lineWidth = w * .018; g.beginPath(); g.moveTo(x, t0 + 4); g.lineTo(x, t0 - w * .24); g.stroke(); g.fillStyle = a; g.beginPath(); g.moveTo(x, t0 - w * .24); g.quadraticCurveTo(x + w * .13, t0 - w * .27, x + w * .27, t0 - w * .18); g.quadraticCurveTo(x + w * .12, t0 - w * .17, x, t0 - w * .1); g.fill(); }); },
      cerca(y) { com('source-over', 1, () => { for (let x = 20; x < W; x += 110) { if (x > 760 && x < 1200) continue; const gr = g.createLinearGradient(x - 8, 0, x + 8, 0); gr.addColorStop(0, '#8a6238'); gr.addColorStop(1, '#3a2412'); g.fillStyle = gr; g.fillRect(x - 8, y - 78, 16, 88); g.beginPath(); g.moveTo(x - 8, y - 78); g.lineTo(x, y - 94); g.lineTo(x + 8, y - 78); g.fill(); if ((x > 650 && x < 760) || x + 110 > W) continue; for (const d of [-60, -26]) { const h2 = g.createLinearGradient(0, y + d, 0, y + d + 13); h2.addColorStop(0, '#9a7044'); h2.addColorStop(1, '#4a2f18'); g.fillStyle = h2; g.fillRect(x + 6, y + d, 100, 12); } } }); },
      pato(x, y, k) { com('source-over', 1, () => { g.translate(x, y); g.scale(k, k); const bola = (cx, cy, rx, ry, luz, meio, som) => { const q = g.createRadialGradient(cx - rx * .35, cy - ry * .45, rx * .08, cx, cy, Math.max(rx, ry) * 1.1); q.addColorStop(0, luz); q.addColorStop(.5, meio); q.addColorStop(1, som); g.fillStyle = q; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, 7); g.fill(); };
        g.fillStyle = 'rgba(40,90,110,.45)'; g.beginPath(); g.ellipse(0, 4, 205, 22, 0, 0, 7); g.fill();
        g.fillStyle = '#e8a406'; g.beginPath(); g.moveTo(110, -90); g.quadraticCurveTo(190, -120, 200, -165); g.quadraticCurveTo(222, -90, 150, -35); g.fill(); bola(10, -68, 165, 78, '#fff3a0', '#ffd21f', '#e09a00'); bola(40, -78, 82, 44, '#ffe96a', '#fbc512', '#d08c00'); bola(-75, -190, 84, 80, '#fff6b0', '#ffd62a', '#e6a200');
        const bi = g.createLinearGradient(0, -190, 0, -140); bi.addColorStop(0, '#ff9a3a'); bi.addColorStop(1, '#d8500a'); g.fillStyle = bi; g.beginPath(); g.moveTo(-140, -186); g.quadraticCurveTo(-205, -186, -208, -166); g.quadraticCurveTo(-180, -146, -134, -154); g.fill(); g.strokeStyle = '#a83a04'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-204, -167); g.quadraticCurveTo(-165, -172, -138, -167); g.stroke();
        g.fillStyle = '#11131c'; for (const [a, b2] of [[-150, 48], [-92, 60]]) { g.beginPath(); g.roundRect(a, -222, b2, 36, [6, 6, 18, 18]); g.fill(); } g.fillRect(-106, -219, 20, 8); g.fillRect(-36, -217, 40, 7); g.fillStyle = 'rgba(150,215,255,.55)'; for (const a of [-140, -80]) { g.beginPath(); g.moveTo(a, -217); g.lineTo(a + 14, -217); g.lineTo(a + 4, -195); g.lineTo(a - 4, -201); g.fill(); }
        // boia
        for (let i = 0; i < 16; i++) { const a0 = i * Math.PI / 8; g.strokeStyle = i % 2 ? '#ff4a5a' : '#ffffff'; g.lineWidth = 26; g.beginPath(); g.ellipse(5, -14, 186, 26, 0, a0, a0 + Math.PI / 8 + .02); if (a0 < Math.PI) g.stroke(); } g.fillStyle = 'rgba(60,150,170,.35)'; g.beginPath(); g.ellipse(0, 18, 235, 14, 0, 0, 7); g.fill(); }); },
      guardasol(x, y, k) { com('source-over', 1, () => { g.translate(x, y); g.scale(k, k); g.fillStyle = 'rgba(90,50,10,.35)'; g.beginPath(); g.ellipse(40, 4, 150, 20, 0, 0, 7); g.fill(); g.rotate(-.1); g.fillStyle = '#f2ead8'; g.fillRect(-5, -290, 10, 292); const cs = ['#ff4a4a', '#ffffff']; for (let i = 0; i < 8; i++) { const p = q => Math.sin((q / 8 - .5) * Math.PI) * 170; g.fillStyle = cs[i % 2]; g.beginPath(); g.moveTo(0, -335); g.quadraticCurveTo(p(i) * .8, -320, p(i), -225); g.quadraticCurveTo((p(i) + p(i + 1)) / 2, -240, p(i + 1), -225); g.quadraticCurveTo(p(i + 1) * .8, -320, 0, -335); g.fill(); } const s = g.createLinearGradient(-170, 0, 170, 0); s.addColorStop(0, 'rgba(255,255,220,.2)'); s.addColorStop(1, 'rgba(60,0,30,.45)'); g.fillStyle = s; g.beginPath(); g.moveTo(-170, -225); g.quadraticCurveTo(-136, -320, 0, -335); g.quadraticCurveTo(136, -320, 170, -225); g.fill(); }); },
      cadeira(x, y) { com('source-over', 1, () => { g.translate(x, y); g.fillStyle = 'rgba(90,50,10,.35)'; g.beginPath(); g.ellipse(60, 6, 150, 14, 0, 0, 7); g.fill(); g.strokeStyle = '#f6efe0'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(-60, 0); g.lineTo(10, -58); g.moveTo(170, 0); g.lineTo(130, -48); g.moveTo(20, 0); g.lineTo(-10, -50); g.stroke(); const fx = ['#1aa0d8', '#ffffff']; g.lineWidth = 17; g.lineCap = 'butt'; for (let i = 0; i < 6; i++) { g.strokeStyle = fx[i % 2]; g.beginPath(); g.moveTo(-10 + i * 28, -50); g.lineTo(18 + i * 28, -50); g.stroke(); } for (let i = 0; i < 5; i++) { g.strokeStyle = fx[(i + 1) % 2]; g.beginPath(); g.moveTo(-10 - i * 15, -50 - i * 25); g.lineTo(-25 - i * 15, -75 - i * 25); g.stroke(); } }); },
      bola(x, y, s) { com('source-over', 1, () => { g.fillStyle = 'rgba(90,50,10,.35)'; g.beginPath(); g.ellipse(x + 16, y + s, s * 1.1, s * .2, 0, 0, 7); g.fill(); g.beginPath(); g.arc(x, y, s, 0, 7); g.clip(); ['#ff4a4a', '#ffffff', '#2a9af0', '#ffffff', '#ffd22a', '#ffffff'].forEach((k, i) => { g.fillStyle = k; g.beginPath(); g.moveTo(x - s * .25, y - s * .35); g.arc(x - s * .25, y - s * .35, s * 2, i * 1.0472 + .3, (i + 1) * 1.0472 + .32); g.fill(); }); const q = g.createRadialGradient(x - s * .35, y - s * .45, s * .1, x, y, s); q.addColorStop(0, 'rgba(255,255,255,.65)'); q.addColorStop(.4, 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(40,10,30,.5)'); g.fillStyle = q; g.fillRect(x - s, y - s, 2 * s, 2 * s); }); },
      portal(x, y, s, cor) { com('screen', 1, () => { g.fillStyle = radial(x, y, s * 2.6, cor); g.fillRect(0, 0, W, H); g.translate(x, y); g.scale(.8, 1); g.lineCap = 'round'; g.shadowColor = cor; g.shadowBlur = 16 * escala; for (let i = 0; i < 90; i++) { const a = r() * 6.28, d = s * (.18 + r() * .92), l = .5 + r() * 1.5; g.globalAlpha = .12 + r() * .4; g.strokeStyle = r() < .3 ? '#e8fff2' : cor; g.lineWidth = 1 + r() * 7 * (d / s); g.beginPath(); for (let q = 0; q <= 14; q++) { const u = q / 14, dd = d * (1 - u * .28), aa = a + l * u; g[q ? 'lineTo' : 'moveTo'](Math.cos(aa) * dd, Math.sin(aa) * dd); } g.stroke(); } });
        com('source-over', 1, () => { const q = g.createRadialGradient(x, y, 0, x, y, s * .6); q.addColorStop(0, 'rgba(0,14,8,.95)'); q.addColorStop(1, 'rgba(0,14,8,0)'); g.fillStyle = q; g.fillRect(x - s, y - s, 2 * s, 2 * s); });
        for (const [dx, dy, k, v] of [[-560, 60, 1, 1], [560, 20, 1.15, -1], [-330, -90, .7, 1], [350, -130, .65, -1], [-800, -40, .8, 1], [800, -90, .85, -1]]) com('screen', .62, () => { g.translate(x + dx, y + dy); g.scale(k * v, k); const q = g.createLinearGradient(0, -60, -150, 150); q.addColorStop(0, '#d8ffe8'); q.addColorStop(.4, cor + 'b0'); q.addColorStop(1, cor + '00'); g.fillStyle = q; g.shadowColor = cor; g.shadowBlur = 26 * escala; g.beginPath(); g.moveTo(0, -62); g.bezierCurveTo(44, -62, 48, -8, 26, 14); g.bezierCurveTo(24, 60, -30, 90, -150, 170); g.bezierCurveTo(-96, 90, -60, 50, -34, 6); g.bezierCurveTo(-50, -30, -38, -62, 0, -62); g.fill(); g.globalCompositeOperation = 'source-over'; g.shadowBlur = 0; g.globalAlpha = .75; g.fillStyle = '#02140b'; for (const [a, b2, c1, d2] of [[-13, -24, 8, 11], [15, -24, 8, 11], [2, 4, 8, 14]]) { g.beginPath(); g.ellipse(a, b2, c1, d2, 0, 0, 7); g.fill(); } }); },
      cidade() { com('source-over', 1, () => {
        const ch = 640, ce = g.createLinearGradient(0, 0, 0, ch); ce.addColorStop(0, '#0a0624'); ce.addColorStop(.55, '#3a1266'); ce.addColorStop(1, '#e0489a'); g.fillStyle = ce; g.fillRect(0, 0, W, ch);
        for (const [cor, janela, mn, mx, lw] of [['#2a1150', .25, 260, 470, 120], ['#160a34', .45, 170, 390, 170]]) for (let x = -30; x < W;) { const w = lw * (.6 + r() * .7), h = mn + r() * (mx - mn); g.fillStyle = cor; g.fillRect(x, ch - h, w, h); if (r() < .5) g.fillRect(x + w * .45, ch - h - 46, 5, 46); for (let yy = ch - h + 16; yy < ch - 40; yy += 23) for (let xx = x + 11; xx < x + w - 14; xx += 19) if (r() < janela) { g.fillStyle = ['#ffd98a', '#8ad8ff', '#ff9ad0', '#fff0c8'][Math.floor(r() * 4)]; g.globalAlpha = .35 + r() * .5; g.fillRect(xx, yy, 9, 12); } g.globalAlpha = 1; x += w + 4; }
        // lojas nas laterais
        for (const [x, w] of [[-10, 430], [W - 420, 430]]) { const q = g.createLinearGradient(x, 0, x + w, 0); q.addColorStop(0, x < 0 ? '#1c1030' : '#0e0820'); q.addColorStop(1, x < 0 ? '#0e0820' : '#1c1030'); g.fillStyle = q; g.fillRect(x, 60, w, 620); g.fillStyle = '#ffcf80'; g.globalAlpha = .9; const v = g.createLinearGradient(0, 480, 0, 670); v.addColorStop(0, '#ffe0a0'); v.addColorStop(1, '#ff7a3a'); g.fillStyle = v; g.fillRect(x + 40, 490, w - 80, 180); g.globalAlpha = 1; g.fillStyle = '#1a0c20'; for (let k = 1; k < 5; k++) g.fillRect(x + 40 + k * (w - 80) / 5 - 4, 490, 8, 180); for (let k = 0; k < 9; k++) { g.fillStyle = k % 2 ? '#fff2e0' : '#d8203a'; g.beginPath(); g.moveTo(x + 22 + k * (w - 44) / 9, 440); g.lineTo(x + 22 + (k + 1) * (w - 44) / 9, 440); g.lineTo(x + 10 + (k + 1) * (w - 20) / 9, 498); g.lineTo(x + 10 + k * (w - 20) / 9, 498); g.fill(); } }
        // chão molhado
        const ca = g.createLinearGradient(0, ch, 0, H); ca.addColorStop(0, '#2c1440'); ca.addColorStop(.35, '#1a0e2c'); ca.addColorStop(1, '#0c0716'); g.fillStyle = ca; g.fillRect(0, ch + 20, W, H); g.strokeStyle = 'rgba(190,130,255,.13)'; g.lineWidth = 2; for (let i = -16; i <= 16; i++) { g.beginPath(); g.moveTo(W / 2 + i * 62, ch + 20); g.lineTo(W / 2 + i * 210, H); g.stroke(); } for (let i = 0; i < 9; i++) { const y = ch + 20 + Math.pow(i / 9, 1.8) * 360; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
        // público
        for (let x = 430; x < W - 430; x += 25 + r() * 15) { const h = 96 + r() * 36, y = ch + 24; g.fillStyle = ['#0a0516', '#120824', '#1a0a2c'][Math.floor(r() * 3)]; g.beginPath(); g.arc(x, y - h, 14, 0, 7); g.fill(); g.beginPath(); g.roundRect(x - 21, y - h + 14, 42, h, [16, 16, 0, 0]); g.fill(); if (r() < .3) { g.strokeStyle = g.fillStyle; g.lineWidth = 11; g.lineCap = 'round'; g.beginPath(); g.moveTo(x + 13, y - h + 28); g.lineTo(x + 25, y - h - 32); g.stroke(); } }
        const pl = (x, y, tx, tam, cor, vert) => { for (const [modo, dy, esc, al] of [['source-over', 0, 1, 1], ['screen', 0, -1, .28]]) com(modo, al, () => { if (esc < 0) { g.translate(0, 2 * (ch + 20) + 30); g.scale(1, -1); g.filter = `blur(${7 * escala}px)`; } g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${tam}px "Arial Black", Arial, sans-serif`; g.lineJoin = 'round'; const ls = vert ? [...tx] : [tx]; ls.forEach((l, i) => { const yy = y + i * tam * 1.02; g.shadowColor = cor; g.shadowBlur = 34 * escala; g.strokeStyle = cor; g.lineWidth = tam * .11; g.strokeText(l, x, yy); g.shadowBlur = 12 * escala; g.fillStyle = '#fff6ff'; g.fillText(l, x, yy); }); }); };
        pl(990, 170, 'LEGEND', 128, '#ff2a8a'); pl(990, 282, 'FIGHT NIGHT', 56, '#20d8ff'); pl(205, 380, 'LANCHES', 54, '#ffb020'); pl(W - 205, 380, 'KARAOKÊ', 54, '#3dff9a'); pl(80, 130, 'BAR', 60, '#20d8ff', 1); pl(W - 80, 110, 'JOGO', 54, '#ff4a4a', 1);
        for (const [cor, x] of [['#ff2a8a', 990], ['#ffb020', 205], ['#3dff9a', W - 205]]) { g.globalCompositeOperation = 'screen'; g.globalAlpha = .3; g.fillStyle = radial(x, ch + 60, 520, cor); g.fillRect(0, ch, W, H); } }); },
    };
    TEMAS_SALA[id][2](t); return c;
  }
  const baseTema = id => { const b = TEMAS_SALA[id][1]; return b === 's1' ? SALA_URL(1) : b === 's2' ? SALA_URL(2) : BAT_URL(b); };
  // pinta o tema e guarda como imagem comprimida: a tela grande de desenho (8 MB) é descartada em seguida
  async function imagemTema(id) {
    const c = pintarSala(id, await carregarImg(baseTema(id)));
    const url = c.toDataURL('image/jpeg', .93); c.width = c.height = 1;   // toBlob espera o navegador ficar ocioso e às vezes passa de 1 s
    return carregarImg(url);
  }
  let fonteSalaAtual = null;   // guarda só a imagem escolhida
  function fonteSala(alvo, original) {
    let src = SALA_URL(original);
    if (alvo === 'arena') src = SALA_URL(1); else if (alvo === 'coliseu') src = SALA_URL(2);
    else if (alvo === 'proprio') { const a = APP && APP.temas()['sala:proprio']; if (!a) return Promise.reject(new Error('sem imagem')); src = 'lrtema://img/' + encodeURIComponent(a) + '?v=' + versaoSala; }
    else if (TEMAS_SALA[alvo]) src = 'tema:' + alvo;
    else if (alvo) src = BAT_URL(alvo);
    if (!fonteSalaAtual || fonteSalaAtual.src !== src) { const f = { src, img: src.startsWith('tema:') ? imagemTema(alvo) : carregarImg(src) }; f.img.catch(() => { if (fonteSalaAtual === f) fonteSalaAtual = null; }); fonteSalaAtual = f; }
    return fonteSalaAtual.img;
  }
  async function definirVisual(chave, valor) {
    VIS[chave] = valor;
    if (chave === 'castelo') for (const k of [...cacheCastelo.keys()]) if (k.endsWith('@1') && k !== valor + '@1') cacheCastelo.delete(k);   // não acumula temas testados
    if (chave === 'sala') localStorage.painelLR_sala = JSON.stringify(valor);
    else if (APP && APP.definirVisual) await APP.definirVisual(chave, valor); else localStorage.painelLR_vis = JSON.stringify(VIS);
    aplicarVisual();
  }
  // copia a imagem para dentro da textura (mesmo tamanho/posição da original)
  function gravarTextura(tex, fonte, cobrir) {
    const bm = tex.bitmap; if (!bm || !bm.width) return false;
    const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
    const ox = Math.round((tex.uv ? tex.uv[0] : 0) * bm.width), oy = Math.round((tex.uv ? tex.uv[1] : 0) * bm.height);
    if (cobrir) {   // preenche sem esticar: corta a sobra, mantendo o chão (parte de baixo)
      const w = tex.uv ? Math.round((tex.uv[2] - tex.uv[0]) * bm.width) : bm.width, h = tex.uv ? Math.round((tex.uv[5] - tex.uv[1]) * bm.height) : bm.height;
      const e = Math.max(w / fonte.width, h / fonte.height), sw = w / e, sh = h / e;
      c.getContext('2d').drawImage(fonte, (fonte.width - sw) / 2, fonte.height - sh, sw, sh, ox, oy, w, h);
    } else c.getContext('2d').drawImage(fonte, ox, oy, tex.width || bm.width, tex.height || bm.height);
    bm.loadImageSource(c, true); return true;
  }
  // ---------- partículas animadas por cima do castelo (abaixo dos menus, sem bloquear cliques) ----------
  const PARTICULAS = { sakura: 'petala', inverno: 'neve', outono: 'folha', noite: 'vagalume' };
  function texturasParticula(L, tipo) {
    const lista = [];
    const fazer = (w, h, desenho) => { const c = document.createElement('canvas'); c.width = w; c.height = h; desenho(c.getContext('2d'), w, h); const t2 = new L.Texture2D(w, h, 1, false, false); t2.loadImageSource(c, true); lista.push(new L.Texture(t2)); };
    if (tipo === 'petala' || tipo === 'folha') {
      const cores = tipo === 'petala' ? [['#ffd1e3', '#ff8fbf'], ['#ffe4ef', '#f7a8c8'], ['#ffc2da', '#ff7aa8'], ['#fff0f6', '#ffb3cf']]
        : [['#ffcf5a', '#e07a1f'], ['#ffb347', '#c2491b'], ['#f6d365', '#d98a2b'], ['#ff9a5a', '#a83a12']];
      for (const [a, b] of cores) fazer(30, 24, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.beginPath();
        if (tipo === 'petala') { g.moveTo(2, 12); g.bezierCurveTo(6, 0, 21, 0, 28, 9); g.lineTo(24, 12); g.lineTo(28, 15); g.bezierCurveTo(21, 24, 6, 24, 2, 12); }
        else { g.moveTo(2, 12); g.quadraticCurveTo(15, -2, 28, 12); g.quadraticCurveTo(15, 26, 2, 12); }
        g.fill(); g.globalAlpha = .4; g.strokeStyle = tipo === 'petala' ? '#fff' : '#7a3a10'; g.beginPath(); g.moveTo(4, 12); g.lineTo(24, 12); g.stroke();
      });
    } else if (tipo === 'neve') {
      for (const r of [3, 4, 5, 6]) fazer(r * 4, r * 4, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(240,248,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    } else {
      for (const cor of ['255,230,120', '200,255,140', '255,210,90']) fazer(24, 24, (g, w) => { const gr = g.createRadialGradient(12, 12, 0, 12, 12, 12); gr.addColorStop(0, `rgba(${cor},1)`); gr.addColorStop(.25, `rgba(${cor},.8)`); gr.addColorStop(1, `rgba(${cor},0)`); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    }
    return lista;
  }
  function ligarParticulas(w, cn, tipo) {
    const L = w.Laya, mapa = cn.mapa; if (!mapa || mapa.destroyed) return;
    if (mapa.__lrPart && mapa.__lrPart.tipo === tipo && !mapa.__lrPart.destroyed) return;
    desligarParticulas(cn);
    const texs = texturasParticula(L, tipo);
    const camada = new L.Sprite(); camada.mouseEnabled = false; camada.name = 'lrParticulas'; camada.tipo = tipo; mapa.addChild(camada); mapa.__lrPart = camada;
    const W = cn.largura || 1596, H = cn.altura || 1009;
    const qtd = { petala: 110, folha: 70, neve: 160, vagalume: 55 }[tipo];
    const ps = [];
    const novo = (p, topo) => {
      p.x = Math.random() * (W + 300) - 150; p.y = topo ? -30 - Math.random() * 200 : Math.random() * H; p.fase = Math.random() * 6.28;
      if (tipo === 'vagalume') { p.y = Math.random() * H; p.vx = (Math.random() - .5) * .5; p.vy = (Math.random() - .5) * .4; p.e = .5 + Math.random() * .8; p.giro = 0; }
      else if (tipo === 'neve') { p.vy = .6 + Math.random() * 1.1; p.vx = .1 + Math.random() * .4; p.e = .5 + Math.random() * .8; p.giro = 0; }
      else { p.vy = .45 + Math.random() * .8; p.vx = .25 + Math.random() * .55; p.e = .5 + Math.random() * .7; p.giro = (Math.random() - .5) * 2.2; p.rotation = Math.random() * 360; }
      p.scaleX = p.scaleY = p.e; p.alpha = .65 + Math.random() * .35;
    };
    for (let i = 0; i < qtd; i++) { const p = new L.Sprite(); const t = texs[i % texs.length]; p.texture = t; p.pivot(t.width / 2, t.height / 2); p.mouseEnabled = false; novo(p, false); camada.addChild(p); ps.push(p); }
    const passo = () => {
      if (camada.destroyed || !camada.parent) { L.timer.clear(camada, passo); return; }
      for (const p of ps) {
        p.fase += .03;
        if (tipo === 'vagalume') { p.x += p.vx + Math.sin(p.fase) * .35; p.y += p.vy + Math.cos(p.fase * .8) * .3; p.alpha = .35 + .65 * Math.abs(Math.sin(p.fase * .7)); if (p.x < -40 || p.x > W + 40 || p.y < -40 || p.y > H + 40) novo(p, false); continue; }
        p.y += p.vy; p.x += p.vx + Math.sin(p.fase) * (tipo === 'neve' ? .35 : .6);
        if (p.giro) { p.rotation += p.giro; p.scaleX = p.e * Math.cos(p.fase * 1.3); }
        if (p.y > H + 30 || p.x > W + 160) novo(p, true);
      }
    };
    L.timer.frameLoop(1, camada, passo);
  }
  function desligarParticulas(cn) {
    const c = cn && cn.mapa && cn.mapa.__lrPart; if (!c) return;
    try { c.destroy(true); } catch (_) {}
    cn.mapa.__lrPart = null;
  }
  let aplicando = false, versaoProprio = 0, versaoSala = 0;
  async function aplicarVisual() {
    if (aplicando) return; aplicando = true;
    try {
      for (const f of document.querySelectorAll('iframe')) {
        const j = jogoSync(f); const w = f.contentWindow; if (!j || !w || !w.Laya) continue;
        // castelo
        try {
          const alvo = VIS.castelo || 'padrao'; const chave = alvo === 'proprio' ? 'proprio#' + versaoProprio : alvo;
          // o jogo tem dois fundos: o normal (1) e o de época, como o Natal (2). Pinta o que estiver carregado;
          // no "Padrão", cada um volta para o desenho original dele ('inverno' é a própria arte do fundo 2)
          for (const n of [1, 2]) {
            const tex = texturaCarregada(j, 'asset.castle.InnerCityBgAsset' + n); const bm = tex && tex.bitmap;
            if (!bm || !bm.width || (bm.__lr || 'padrao') === chave) continue;
            const fonte = await fonteCastelo(n === 2 && alvo === 'padrao' ? 'inverno' : alvo).catch(() => null);
            if (fonte && gravarTextura(tex, fonte)) bm.__lr = chave;
          }
          // partículas do tema (só na cena do castelo)
          const cn = j.cena; const tipo = cfg.particulas !== false && PARTICULAS[alvo];
          if (cn && cn.raiz && cn.raiz.name === 'castelo' && cn.mapa) { if (tipo) ligarParticulas(w, cn, tipo); else desligarParticulas(cn); }
        } catch (e) { console.warn('[painelLR] visual castelo', e); }
        // sala de espera da Arena e do Coliseu (a sala de campanha usa a mesma arte e fica no original)
        try {
          const cn = j.cena;
          if (cn && cn.raiz && cn.raiz.name === 'sala') {
            const alvo = cn.pvp ? VIS.sala || 0 : 0, chave = alvo === 'proprio' ? 'proprio#' + versaoSala : alvo;
            for (const [nome, original] of SALA_FUNDOS) {
              const tex = texturaCarregada(j, nome); const bm = tex && tex.bitmap;
              if (!bm || !bm.width || (bm.__lr || 0) === chave) continue;
              const fonte = await fonteSala(alvo, original).catch(() => null);
              if (fonte && gravarTextura(tex, fonte, true)) bm.__lr = chave;
            }
            const ef = cn.antessala && cn.antessala._backEffect;   // brilho desenhado para o fundo original
            if (ef && !ef.destroyed && ef.visible !== !alvo) ef.visible = !alvo;
          }
        } catch (e) { console.warn('[painelLR] visual sala', e); }
        // batalhas
        try {
          const L = w.Laya, mapa = L.Loader && L.Loader.loadedMap; if (!mapa) continue;
          for (const url of Object.keys(mapa)) {
            const m = url.match(/sceneIma\/(\d+)\/map\1\.swf_0\./); if (!m) continue;
            const tex = L.loader.getRes(url); const bm = tex && tex.bitmap; if (!bm || !bm.width) continue;
            const alvo = (VIS.batalha | 0) || +m[1];
            if ((bm.__lr || +m[1]) === alvo) continue;
            const fonte = await fonteBatalha(alvo).catch(() => null);
            if (fonte && gravarTextura(tex, fonte)) bm.__lr = alvo;
          }
        } catch (e) { console.warn('[painelLR] visual batalha', e); }
      }
    } finally { aplicando = false; }
  }
  setInterval(aplicarVisual, 700);

  // =====================================================================
  // Histórico de Arena/Coliseu: adversários (nome, nível, classe, servidor, poder quando o jogo tem)
  // e resultado de cada luta. Guardado neste computador (últimas 1000 lutas).
  // =====================================================================
  const HIST_CHAVE = 'painelLR_hist';
  const CLASSES = { 1: 'Guerreiro', 2: 'Arqueiro', 3: 'Mago' };
  const classeDe = job => CLASSES[job > 3 ? Math.ceil(job / 2) : job] || '—';
  let historico = (() => { try { return JSON.parse(localStorage[HIST_CHAVE] || '[]'); } catch (_) { return []; } })();
  const salvarHist = () => { try { if (historico.length > 1000) historico = historico.slice(-1000); localStorage[HIST_CHAVE] = JSON.stringify(historico); } catch (_) {} };
  const tipoPvp = t => { const h = new Date(t).getHours(); return (h >= 9 && h < 11) || (h >= 21 && h < 23) ? 'Coliseu' : (h >= 11 && h < 13) || (h >= 19 && h < 21) ? 'Arena' : 'PvP'; };
  // procura o poder de um jogador nos dados que o jogo já tem carregados (salas, listas)
  function poderConhecido(j, userId) {
    let achado = 0; const vistos = new Set();
    const olhar = (o, prof) => {
      if (achado || !o || typeof o !== 'object' || prof > 3 || vistos.has(o)) return; vistos.add(o);
      if (o.userId === userId && (o.fightingCapacity || o.fightPower || o.combatPower)) { achado = o.fightingCapacity || o.fightPower || o.combatPower; return; }
      const vals = o instanceof Map ? [...o.values()] : Array.isArray(o) ? o : Object.values(o);
      for (const v of vals.slice(0, 300)) if (v && typeof v === 'object') olhar(v, prof + 1);
    };
    try { olhar(j.salas, 0); } catch (_) {}
    return achado | 0;
  }
  function registrarLuta(j, cn) {
    const m = cn.modelo, prep = cn.prep || (m && m.prep); if (!m || !prep) return null;
    const lado = m.selfSide || prep.side || 1; const meuId = j.jogador.id;
    const herois = (prep.heros || []).filter(h => h && h.nickName);
    const rec = {
      t: Date.now(), conta: j.jogador.apelido, contaId: meuId, tipo: tipoPvp(Date.now()), r: null,
      eu: { nivel: j.jogador.nivel | 0, poder: j.jogador.poder | 0 },
      aliados: herois.filter(h => h.side === lado && h.userId !== meuId).map(h => h.nickName),
      oponentes: herois.filter(h => h.side !== lado).map(h => ({ nick: h.nickName, nivel: h.grade | 0, classe: classeDe(h.job | 0), servidor: h.serverName || '', poder: poderConhecido(j, h.userId), userId: h.userId })),
    };
    return rec;
  }
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); const cn = j && j.cena;
        if (!cn || !cn.raiz || cn.raiz.name !== 'batalha' || cn.__lrHist) continue;
        if (!cn.prep || cn.prep.battleType !== 10 || !cn.modelo) continue;   // 10 = salas de Arena/Coliseu
        const rec = registrarLuta(j, cn); if (!rec) continue;
        cn.__lrHist = rec;
        const off = j.socket.ao(4103, pk => {
          try { rec.r = pk.msg.int(1) === 2 ? 'd' : 'v'; } catch (_) { rec.r = '?'; }
          historico.push(rec); salvarHist(); try { off && off(); } catch (_) {}
          if (secao === 'pvp' || secao === 'contas') desenharSecao();
        });
      } catch (e) { console.warn('[painelLR] histórico', e); }
    }
  }, 1000);
  function estatisticas(filtro) {
    const l = historico.filter(filtro); const v = l.filter(x => x.r === 'v').length, d = l.filter(x => x.r === 'd').length;
    return { v, d, n: v + d, taxa: v + d ? Math.round(v * 100 / (v + d)) : null };
  }
  const hojeIni = () => { const d = new Date(); if (d.getHours() < 5) d.setDate(d.getDate() - 1); d.setHours(5, 0, 0, 0); return +d; };   // o dia do jogo vira às 5h

  // =====================================================================
  // Reconexão automática: quando o jogo desiste de reconectar sozinho ("Conexão perdida"),
  // recarrega a aba (a conta salva entra de novo sem senha) e retoma a automação daquela conta.
  // Não reconecta se a conta foi aberta em outro lugar.
  // =====================================================================
  // Insiste até voltar: cada conta tem a sua contagem, com espera cada vez maior (30 s, 2 min e depois 5 min).
  const reconexao = { log: [] };
  const esperaRec = n => n <= 3 ? 30e3 : n <= 6 ? 2 * 60e3 : 5 * 60e3;
  function recarregarConta(f, id, nome, motivo) {
    const r = f.__rec = f.__rec || { n: 0, prox: 0 }; if (Date.now() < r.prox) return false;
    r.n++; r.prox = Date.now() + Math.max(90e3, esperaRec(r.n)); r.em = Date.now();
    if (r.n === 1 || !reconexao.log.length) reconexao.log.push({ t: Date.now(), nome });
    toast(`${nome}: ${motivo} — reconectando…${r.n > 1 ? ' (tentativa ' + r.n + ')' : ''}`);
    if (!f.__retomar) { const r0 = porConta.get(id); f.__retomar = { modo: r0 && r0.modo, token: r0 && r0.token, id, nome }; }
    f.__quedaDesde = 0; f.__semJogoDesde = 0;
    try { const ss = f.contentWindow.sessionStorage; ss.removeItem('fm_reconexoes'); ss.setItem('fm_auto', '1'); f.contentWindow.location.reload(); }
    catch (_) { try { sessionStorage.setItem('fm_auto', '1'); } catch (_) {} f.src = f.src; }   // página de erro do navegador: abre o endereço da aba de novo
    return true;
  }
  // a aba não voltou ao jogo (manutenção, internet fora, tela de login parada)? só insiste em conta que caiu ou que está com automação
  function vigiarAbaSemJogo(f, j) {
    if (j && j.jogador && j.jogador.id) { f.__contaOk = { id: j.jogador.id, nome: j.jogador.apelido || ('#' + j.jogador.id) }; f.__semJogoDesde = 0; if (f.__rec && !j._quedaAvisada && Date.now() - f.__rec.em > 5 * 60e3) f.__rec = null; return; }
    const k = f.__contaOk; if (!k || cc(k.id, 'reconectar') === false || !(f.__retomar || porConta.has(k.id))) { f.__semJogoDesde = 0; return; }
    f.__semJogoDesde = f.__semJogoDesde || Date.now(); if (Date.now() - f.__semJogoDesde < 90e3) return;
    try { const a = f.contentDocument && f.contentDocument.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value) return; } catch (_) {}   // a pessoa está digitando
    recarregarConta(f, k.id, k.nome, 'o jogo não abriu');
  }
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      let j = null; try { j = jogoSync(f); } catch (_) {}
      try { vigiarAbaSemJogo(f, j); } catch (_) {}
      try {
        if (j && j.jogador && cc(j.jogador.id, 'reconectar') === false) continue;
        if (j && j.sessaoTomada) { f.__retomar = null; if (!f.__avisouTomada) { f.__avisouTomada = 1; toast(`${j.jogador.apelido}: conta aberta em outro lugar — não vou reconectar.`); } continue; }
        if (j && j._quedaAvisada) {
          f.__quedaDesde = f.__quedaDesde || Date.now();
          if (Date.now() - f.__quedaDesde < 8000) continue;
          recarregarConta(f, j.jogador.id, j.jogador.apelido, 'conexão caiu');
          continue;
        }
        // voltou: retoma a automação que estava rodando (a Arena se retoma sozinha)
        if (j && f.__retomar && j.jogador && j.jogador.id && j.cena && j.cena.raiz) {
          const r = f.__retomar; f.__retomar = null; toast(`${r.nome}: reconectado.`);
          const r1 = porConta.get(r.id);
          if (r.modo && r.modo !== 'pvp' && r1 && r1.token === r.token) {
            const c = { id: j.jogador.id, nome: j.jogador.apelido || ('#' + j.jogador.id), jogo: j, frame: f };
            const ativo = () => { const x = porConta.get(r.id); return !!x && x.token === r.token; }; c.ativo = ativo;
            const fn = LOOPS()[r.modo];
            if (fn) setTimeout(() => fn(c, ativo).catch(e => status(c, 'Erro: ' + e.message)), 5000);
          }
        }
      } catch (_) {}
    }
  }, 4000);

  // =====================================================================
  // Números de dano clássicos (imagens da época do Flash que ainda estão no servidor):
  // dígitos estilizados (numberRedLow), "Crítico" desenhado e a mancha de sangue atrás.
  // =====================================================================
  const FILTRO_VERMELHO = [1.25, .55, .1, 0, 0, .05, .18, .02, 0, 0, .02, .05, .08, 0, 0, 0, 0, 0, 1, 0];
  function criticoClassico(w, o, estilo) {
    const L = w.Laya; const tira = this._tira('asset.battle.numberRedLow');
    if (!tira || !tira.quadro(0) || !this._tira('asset.battle.CriticalDamageAsset')) return null;
    const pic = new L.Sprite(); pic.mouseEnabled = false;
    const fundo = new L.Sprite(), num = new L.Sprite(), rot = new L.Sprite();
    const r = this._digitos(num, tira, o.valor, 42, 42, 31, 42);
    const k = 1.45; num.scale(k, k);
    if (estilo === 'vermelho') num.filters = [new L.ColorFilter(FILTRO_VERMELHO)];
    const wn = r.w * k, hn = r.h * k;
    this._bitmap(fundo, 'asset.battle.CriticalDamageBgAsset', -24, hn * .12, wn + 64);
    const c = this._bitmap(rot, 'asset.battle.CriticalDamageAsset', wn - 34, -30);
    if (o.parry) this._bitmap(rot, 'asset.battle.ParryAsset', wn - 34 + c.w, -8);
    pic.addChild(fundo); pic.addChild(num); pic.addChild(rot);
    const largura = wn + 40, alto = hn + 30; this.criticos++;
    const aleat = () => (Math.random() < .5 ? -1 : 1) * Math.random();
    if (this.criticos > 1) { pic.x = -largura / 2 + 120 * aleat(); pic.y = -alto / 2 + 60 * aleat(); } else { pic.x = -largura / 2; pic.y = -alto / 2; }
    return this._animar(pic, true, true);
  }
  function normalClassico(w, o, estilo) {
    const L = w.Laya; const tira = this._tira('asset.battle.numberRedLow');
    if (!tira || !tira.quadro(0)) return null;
    const pic = new L.Sprite(); pic.mouseEnabled = false;
    const r = this._digitos(pic, tira, o.valor, 42, 42, 31, 42);
    if (estilo === 'vermelho') pic.filters = [new L.ColorFilter(FILTRO_VERMELHO)];
    if (o.parry) this._bitmap(pic, 'asset.battle.ParryAsset', r.w, 6);
    pic.x = -r.w / 2; pic.y = -r.h / 2;
    return this._animar(pic, false, false);
  }
  function instalarNumeros(f) {
    const w = f.contentWindow; if (!w || !w.__baseJs || w.__lrNumeros) return;
    w.__lrNumeros = 1;
    const achar = async () => {
      try { const m = await lrMod(w, 'batalha/numeros.js'); if (m.FabricaNumeros) return m.FabricaNumeros.prototype; } catch (_) {}
      const j = jogoSync(f); const n = j && j.cena && j.cena.numeros;   // pacote novo: classe interna, pega pela instância da batalha
      if (n && n.criar) return Object.getPrototypeOf(n);
      throw new Error('ainda sem batalha');
    };
    achar().then(P => {
      if (!P || P.__lrOrig) return;
      const orig = P.__lrOrig = P.criar;
      P.criar = function (o) {
        try {
          const est = cfg.estiloCritico || 'vermelho';
          if (!o.add && o.tipo === 2 && est !== 'novo') { const r = criticoClassico.call(this, w, o, est); if (r) return r; }
          if (!o.add && o.tipo === 1 && cfg.danoNormalClassico) { const r = normalClassico.call(this, w, o, est === 'novo' ? 'vermelho' : est); if (r) return r; }
        } catch (e) { console.warn('[painelLR] números de dano', e); }
        return orig.call(this, o);
      };
    }).catch(() => { w.__lrNumeros = 0; });
  }
  setInterval(() => { for (const f of document.querySelectorAll('iframe')) { try { instalarNumeros(f); } catch (_) {} } }, 3000);

  // garante o acesso ao jogo de cada aba mesmo sem automação rodando (para o Auto da luta)
  setInterval(() => { contas().catch(() => {}); }, 5000);



  // ---------- utilidades das diárias ----------
  // Dia do jogo vira às 5h. Registro por conta evita repetir gastos (diamantes/ouro) se rodar duas vezes.
  const diaJogo = () => { const d = new Date(Date.now() - 5 * 3600e3); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const chaveDia = (c, k) => `painelLR_${c.id}_${diaJogo()}_${k}`;
  const feitoHoje = (c, k) => localStorage.getItem(chaveDia(c, k)) === '1';
  const marcarHoje = (c, k) => localStorage.setItem(chaveDia(c, k), '1');
  async function importar(c, caminho) {
    const w = c.frame.contentWindow; c.frame.__mods = c.frame.__mods || {};
    if (!c.frame.__mods[caminho]) c.frame.__mods[caminho] = await lrMod(w, caminho);
    return c.frame.__mods[caminho];
  }
  async function irCastelo(j) {
    try { if (['sala', 'campanha'].includes(cena(j))) { j.salas.sair(); await dorme(1500); } if (cena(j) !== 'castelo' && cena(j) !== 'batalha') await j.entrarCastelo(); } catch (_) {}
  }

  // Bar da Fantasia / Taverna Mágica: conversar com os 5 NPCs (9632 op2 = abrir, op1 = conversar)
  async function etapaBar(c) {
    const j = c.jogo; const bar = j.barFantasia;
    const infos = (bar.listMsg && bar.listMsg.infos) || [];
    if (!infos.length) { bar.operateMagicHotelReq(0); await dorme(1500); }
    for (const npc of ((bar.listMsg && bar.listMsg.infos) || []).slice(0, 5)) {
      bar.operateMagicHotelReq(2, npc.templateId); await dorme(700);
      bar.operateMagicHotelReq(1, npc.templateId); await dorme(1500);
    }
  }
  // Missão de recompensa: usar 5× o Doc. de Recompensa Avançado (com contrato dos elfos já vem concluída)
  async function etapaRecompensa(c) {
    const j = c.jogo; const DOC = 2130005;
    for (let i = 0; i < 5; i++) {
      const it = j.mochila.geral().find(x => x.templateId === DOC);
      if (!it) throw new Error('sem Doc. de Recompensa Avançado');
      const cac = j.cacador;
      if (cac && cac.rewardCount >= cac.maxRewardCount) break;   // limite diário de recompensas
      j.socket.enviar(5006, new (j.Escritor)().int(1, it.pos | 0).int(2, 1).int(3, 1).string(4, '').int(5, 0).fim());
      await dorme(1500);
      // gravado: a missão já vem concluída (contrato dos elfos) e é entregue no rastreamento → 8291 {1: templateId}
      if (cac) for (const [id, r] of cac.aceitas) { try { if (cac.completa(r)) { cac.entregar(+id); await dorme(1000); } } catch (_) {} }
      await dorme(800);
    }
  }
  // Missões de ciclo: 5× "concluir agora" (10 diamantes vinculados cada) — usa a mesma função do botão do jogo
  // O jogo agora pergunta antes (10 diamantes, "Diamante vinculado prioritário" / "Não alertar mais"):
  // liga as mesmas marcas que a janela liga ao confirmar com "Não alertar mais" + vinculado prioritário.
  async function etapaCiclo(c) {
    const j = c.jogo; const mod = await importar(c, 'ui/janelas/missoes_rotina.js'); const rot = j.rotina;
    const prog = () => { const t = tarefaDiaria(j, 56); return t ? t.curCount | 0 : null; };
    let semAvanco = 0;
    for (let i = 0; i < 8; i++) {
      if (tarefaFeita(j, 56) === true) return;
      const antes = prog();
      try { if (!rot.ativa || !rot.ativa()) { rot.aceitar(); await dorme(1500); } } catch (_) {}
      rot.completeRingTaskFlag = true; rot.completeRingTaskUseBind = true;
      if (!cicloVinculado(j)) throw new Error('sem diamantes vinculados (os comuns não são usados)');
      await mod.concluirJa(j); await dorme(2500);
      const depois = prog();
      if (antes != null && depois != null && depois <= antes) { if (++semAvanco >= 2) throw new Error('não avançou (sem diamantes ou ciclos do dia esgotados?)'); }
      else semAvanco = 0;
      if (antes == null && i >= 4) return;   // sem a lista do jogo: faz 5 como antes
    }
  }
  // Guilda: contribuição de ouro (valor nas Configurações; 0 = não contribui), bênção 2×
  async function etapaGuilda(c) {
    const j = c.jogo; const g = j.guilda;
    if (!temGuilda(j)) throw new Error('sem guilda');
    const doar = Math.max(0, Math.floor(+String(cc(c, 'contribuicaoOuro') || 0).replace(/\D/g, '') || 0));
    if (doar > 0 && !(g.todayOffer > 0) && (j.jogador.ouro || 0) >= doar) { g.contribuir(doar, 0); await dorme(2000); }   // 5144 {1: ouro, 2: 0}
    for (let i = 0; i < 2; i++) {                 // bênção (gravado): 5145 {1:1,2:1} e depois coletar o item do altar
      g.isBlessing = true; j.socket.enviar(5145, new (j.Escritor)().int(1, 1).int(2, 1).fim()); await dorme(1200);
      g.coletarAltar(); await dorme(1500);
    }
  }
  // Campanha da guilda: ataca o chefe atual da guilda (o vermelho no mapa = currFightingNodeId, informado pelo servidor)
  // 8554: op 0 pedir dados · op 2 lutar(nodeID) · op 4 retirar todos os prêmios de fase
  async function etapaCampanhaGuilda(c) {
    const j = c.jogo; const mod = await importar(c, 'dados/campanhas_guilda.js');
    const m = mod.campanhasGuilda(j); try { await m.pronto; } catch (_) {}
    m.requestOp(0); await dorme(2500);
    try { if (m.getFightRewards && m.getFightRewards() > 0) { m.requestOp(4); await dorme(1500); } } catch (_) {}   // "Retirar todos os prêmios de fase"
    if ((m.configMaxFightNum | 0) - (m.currFightNum | 0) <= 0) throw new JaFeito('sem ataques hoje');
    const lista = m.nos instanceof Map ? [...m.nos.values()] : Array.isArray(m.nos) ? m.nos : [];
    let id = m.currFightingNodeId;
    if (!(id > 0)) { const n = lista.find(x => x.rewardState === mod.FIGHT_ING); id = n ? n.nodeID : -1; }
    if (!(id > 0)) throw new Error('chefe atual da guilda não encontrado');
    const tpl = m.tempInfo && m.tempInfo(id);
    status(c, 'Diárias → Campanha da guilda: atacando ' + ((tpl && (tpl.NodeName || tpl.Name)) || ('fase ' + id)));
    m.requestOp(2, id);
    if (!await esperaCena(j, 'batalha', 15000)) throw new Error('a luta não começou');
    await esperaCena(j, ['castelo', 'ceu'], 300000);
    try { m.requestOp(0); await dorme(1500); if (m.getFightRewards && m.getFightRewards() > 0) m.requestOp(4); } catch (_) {}
  }
  class JaFeito extends Error {}
  // Lista "Atividades diárias" do jogo (pacote 529 → eventos1.ativDiaria.tarefas "master|son|tipo").
  // Retorna {curCount,isComplete} ou null se o jogo ainda não mandou a lista.
  function tarefaDiaria(j, tipo) {
    const a = j.eventos1 && j.eventos1.ativDiaria; if (!a || !a.tarefas || !a.tarefas.size) return null;
    const mt = a.masterType || 1; let achou = null;
    for (const [k, v] of a.tarefas) { const p = k.split('|').map(Number); if (p[2] === tipo) { if (p[0] === mt) return v; achou = achou || v; } }
    return achou;
  }
  const tarefaFeita = (j, tipo) => { const t = tarefaDiaria(j, tipo); return t ? !!t.isComplete : null; };
  // temGuilda virou propriedade na versão empacotada (antes era função)
  const temGuilda = j => { const g = j.guilda; if (g) { const t = g.temGuilda; if (typeof t === 'function') { try { return !!t.call(g); } catch (_) {} } else if (t != null) return !!t; } return (j.jogador && j.jogador.consortiaId | 0) > 0; };
  // ---------- Multiplayer (Portal dos Heróis) — missão diária TaskType 5 ----------
  // Sala PvE (tipo 0) → escolherMasmorra → iniciar. Dentro do mapa usa o "auto-dirigir" do próprio jogo
  // (anda até o próximo monstro, passa portais e pega baús); se o servidor não liberar o botão, clica nos alvos
  // pela mesma regra do jogo (_alvo). Lutas ficam no Auto (intervalo das lutas).
  const MAPAS_MULTI = [
    [9000, 'Floresta Infernal', 20], [9001, 'Ilha de Theron', 25], [9002, 'Tumba das Trevas', 30], [9003, 'Terra Sanguinária', 35],
    [9004, 'Porta do Abismo', 40], [9005, 'Deserto do Julgamento', 45], [9006, 'Heranças da Morte', 50], [9007, 'Toca dos Dragões', 55],
    [9008, 'Tribo dos Lunos', 60], [9009, 'Santuário do Demônio', 65], [9010, 'Reino da Transmigração', 70], [9011, 'Campo de Batalha Mítico', 70],
    [9012, 'Nirvana de Deus', 80], [9013, 'Floresta Elemental', 80], [9014, 'Pântano da Praga', 80], [9015, 'Caverna do Ouro Negro', 80], [9016, 'Submundo dos Espíritos', 80],
    [9104, 'Porta do Abismo (Pesadelo)', 40], [9105, 'Deserto do Julgamento (Pesadelo)', 45], [9106, 'Heranças da Morte (Pesadelo)', 50], [9107, 'Ninho do Tarrasque (Pesadelo)', 55],
    [9108, 'Tribo dos Lunos (Pesadelo)', 60], [9109, 'Santuário do Demônio (Pesadelo)', 65], [9110, 'Reino da Transmigração (Pesadelo)', 70], [9111, 'Campo de Batalha Mítico (Pesadelo)', 70],
    [9112, 'Nirvana Divina (Pesadelo)', 80], [9113, 'Floresta Elemental (Pesadelo)', 80], [9116, 'Submundo dos Espíritos (Pesadelo)', 80], [9218, 'Pântano da Praga (Pesadelo)', 80],
    [9209, 'Santuário do Demônio (Inferno)', 80], [9210, 'Reino da Transmigração (Inferno)', 80], [9211, 'Campo de Batalha Mítico (Inferno)', 80],
    [9212, 'Nirvana Divino (Inferno)', 80], [9213, 'Floresta Elemental (Inferno)', 80], [9216, 'Submundo dos Espíritos (Inferno)', 80],
  ];
  // mapas multiplayer que o jogo carregou (pega os novos sozinho): Types 0, SonTypes 0, Capacity > 1, fora da campanha comum
  const mapasExtras = new Map();
  function lerMapasDoJogo(j) {
    try {
      const cs = j.salas && j.salas.campanhas; if (!cs || !cs.porId) return;
      const fixos = new Set(MAPAS_MULTI.map(x => x[0]));
      for (const t of cs.porId.values()) {
        const id = +t.CampaignId;
        if ((+t.Types || 0) === 0 && (+t.SonTypes || 0) === 0 && (+t.Capacity || 0) > 1 && !fixos.has(id) && id >= 9000 && id < 10000) mapasExtras.set(id, [id, String(t.CampaignName || id) + ((+t.DifficultyGrade || 1) === 2 ? ' (Pesadelo)' : (+t.DifficultyGrade || 1) === 3 ? ' (Inferno)' : ''), +t.MinLevel || 0]);
      }
    } catch (_) {}
  }
  const listaMapasMulti = () => [...MAPAS_MULTI, ...[...mapasExtras.values()].sort((a, b) => a[0] - b[0]).map(x => [x[0], x[1] + ' · novo', x[2]])];
  function mapaMulti(j, escolha) {
    lerMapasDoJogo(j);
    const cs = j.salas && j.salas.campanhas; const nv = j.jogador.nivel | 0;
    const tpl = id => { const t = cs && cs.template ? cs.template(id) : null; return t && (+t.Types || 0) === 0 && (+t.SonTypes || 0) === 0 && (+t.Capacity || 0) > 1 ? t : null; };
    if (escolha && escolha !== 'auto') { const t = tpl(+escolha); if (!t) throw new Error('mapa multiplayer ' + escolha + ' não existe neste servidor'); if ((+t.MinLevel || 0) > nv) throw new Error(t.CampaignName + ' pede nível ' + t.MinLevel); return t; }
    // automático: o mais fácil liberado no seu nível (menor poder recomendado) — a missão só pede passar 1 vez
    const l = listaMapasMulti().map(([id]) => tpl(id)).filter(t => t && (+t.MinLevel || 0) <= nv);
    l.sort((a, b) => (+a.NeedFightPower || 0) - (+b.NeedFightPower || 0));
    if (!l.length) throw new Error('nenhum mapa multiplayer liberado no seu nível');
    return l[0];
  }
  async function etapaMultiplayer(c, ativo, chaveMapa = 'multiMapa', repetir = false) {
    let j = c.jogo; const sl = j.salas;
    if (!repetir && tarefaFeita(j, 5)) throw new JaFeito();
    if ((sl.multiCopyMaxCount | 0) > 0 && (sl.multiCopyCount | 0) <= 0) throw new Error('sem entradas de multiplayer hoje');
    const tpl = mapaMulti(j, cc(j.jogador.id, chaveMapa)); const id = +tpl.CampaignId;
    const fim = Date.now() + 25 * 60000;
    // dentro da campanha o jogo usa o id do MAPA (ex.: 2091, 2092), não o da campanha (9000)
    const campDoMapa = cz => { try { const t = sl.campanhas.templateDoMapa(cz.mapaId, j.dados); return t ? +t.CampaignId : 0; } catch (_) { return 0; } };
    let falhasSala = 0, ultAlvo = null, ultVisita = 0, ultMapa = 0, iniciei = false, entrou = false, terminou = false, cartaPedida = false, semAlvoDesde = 0;
    while (ativo() && Date.now() < fim) {
      const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
      const cn = cena(j);
      if (cn === 'batalha') { status(c, 'Multiplayer: em combate'); await esperaCena(j, ['campanha', 'castelo', 'ceu', 'sala'], 300000); continue; }
      if (cn === 'campanha') {
        const cz = j.cena;
        // espera o mapa terminar de carregar antes de qualquer coisa (mandar comando no meio da carga trava o personagem)
        if (!cz.carregado || cz.transferindo || !cz.proprio) { status(c, 'Multiplayer: carregando o mapa…'); await dorme(1000); continue; }
        if (!entrou) {
          // só sai se tiver CERTEZA de que é outra campanha (id conhecido e diferente); na dúvida, segue
          const daSala = sl.sala && (sl.sala.campaignId | 0), doMapa = campDoMapa(cz);
          if (daSala !== id && doMapa && doMapa !== id) { status(c, 'Multiplayer: saindo de outra campanha'); try { sl.sairCampanha(); } catch (_) {} await dorme(4000); await irCastelo(j); continue; }
        }
        entrou = true;
        // fim: baú de cartas do último chefão — escolhe a 1ª carta (grátis) pelo clique do próprio jogo; ele fecha e volta à sala
        const bau = j._bauCampanha && j._bauCampanha.frame;
        if (bau && !bau.destroyed) {
          terminou = true;
          if (!cartaPedida && bau._itens && bau._itens.length && bau._itens[0].buttonMode) { cartaPedida = true; try { bau._clique(bau._itens[0]); } catch (_) {} }
          status(c, 'Multiplayer: último chefão derrotado — pegando o baú'); await dorme(1500); continue;
        }
        const ad = cz._autoDirigir; const eu = cz.proprio;
        if (!ad || !eu || !cz.carregado || cz.transferindo) { await dorme(1000); continue; }
        const chefes = (cz.nos || []).filter(x => x.tipo === 41);
        if (chefes.length && chefes.every(x => x.state === 8)) { terminou = true; status(c, 'Multiplayer: chefão final derrotado'); await dorme(1500); continue; }
        if (ad.botao && ad.botao.visible && ad.st.feat === 1) {
          // se um dia o servidor liberar o auto-dirigir, usa o botão do próprio jogo
          if ((ad.st.on !== 1 || ad.pausa) && Date.now() - ultVisita > 4000) { ad._clique(); ultVisita = Date.now(); }
          status(c, 'Multiplayer: ' + tpl.CampaignName + ' — auto-dirigir do jogo'); await dorme(1500); continue;
        }
        // auto-dirigir desligado no servidor: mesma escolha de alvo do jogo (monstros → portal aberto → chefão), clicando nós
        // onde cheguei neste mapa: o jogo usa isso para saber qual portal é a SAÍDA (só grava quando o auto-dirigir dele roda)
        if (ultMapa !== (cz.mapaId | 0) && eu.pronto !== false) { const viuChegar = ultMapa || iniciei; ultMapa = cz.mapaId | 0; if (viuChegar) ad._nascer = { mapa: ultMapa, x: eu.x, y: eu.y }; }
        const vivo = eu.estado !== 1 && eu.estado !== 3;
        if (vivo && eu.parado && !ad._ocupado()) {
          let alvo = ad._alvo();
          if (!alvo) {
            // dois portais abertos e sem saber de onde vim: a entrada é o de número menor ("…01"); vai no outro mais perto
            const portais = (cz.nos || []).filter(x => [62, 63, 171].includes(x.tipo) && x.state === 1).sort((a, b) => b.id - a.id);
            if (portais.length > 1) { const sem = portais.slice(0, -1); sem.sort((a, b) => Math.hypot(eu.x - a.x, eu.y - a.y) - Math.hypot(eu.x - b.x, eu.y - b.y)); alvo = sem[0]; }
          }
          if (!alvo) { if (!semAlvoDesde) semAlvoDesde = Date.now(); status(c, 'Multiplayer: esperando (sem alvo no mapa ' + cz.mapaId + ')'); }
          else {
            semAlvoDesde = 0;
            const repetido = alvo === ultAlvo && Date.now() - ultVisita < (cz.noSelecionado === alvo && cz._noNoAlcance() ? 10000 : 3000);
            if (!repetido) { ultAlvo = alvo; ultVisita = Date.now(); cz.visitarNo(alvo); }
            const tipo = [62, 63, 171].includes(alvo.tipo) ? 'portal' : alvo.tipo === 41 ? 'chefão' : 'monstro';
            status(c, `Multiplayer: ${tpl.CampaignName} · mapa ${cz.mapaId} — indo ao ${tipo}`);
          }
        }
        await dorme(1200); continue;
      }
      if (terminou || (entrou && cn !== 'campanha')) {
        // voltou para a sala depois do baú (ou foi tirado do mapa)
        await dorme(1500); try { if (cena(j) === 'sala') { sl.sair(); await dorme(1500); } } catch (_) {} await irCastelo(j);
        if (terminou) { if (!repetir) placar(c).v++; status(c, 'Multiplayer: concluído ✔'); return; }
        throw new Error('saiu do mapa antes do chefão final');
      }
      if (cn === 'sala' && sl.sala && sl.sala.roomType === 0) {
        if ((sl.sala.campaignId | 0) !== id) { status(c, 'Multiplayer: escolhendo ' + tpl.CampaignName); sl.escolherMasmorra(sl.sala.id, +tpl.DungeonId | 0, id); await dorme(2000); continue; }
        status(c, 'Multiplayer: iniciando ' + tpl.CampaignName);
        sl.iniciar(id, false); iniciei = true;
        if (await esperaCena(j, 'campanha', 30000)) { await dorme(3000); continue; }
        { if (++falhasSala >= 3) { await irCastelo(j); throw new Error('o servidor não iniciou o mapa (sem entradas ou poder baixo?)'); } await dorme(3000); }
        continue;
      }
      if (cn === 'sala') { try { sl.sair(); } catch (_) {} await dorme(2000); continue; }
      if (cn !== 'castelo') { status(c, 'Multiplayer: voltando ao castelo'); await irCastelo(j); await dorme(2000); if (cena(j) !== 'castelo') { await dorme(3000); continue; } }
      status(c, 'Multiplayer: criando sala');
      sl.pedirLista(0); await dorme(800); sl.criarSala(0);
      if (!await esperaCena(j, 'sala', 15000)) { if (++falhasSala >= 3) throw new Error('não conseguiu criar a sala do Portal dos Heróis'); await dorme(4000); }
      await dorme(1500);
    }
    if (Date.now() >= fim) { try { if (cena(j) === 'campanha') sl.sairCampanha(); } catch (_) {} await dorme(2000); await irCastelo(j); throw new Error('passou de 25 min sem concluir'); }
  }
  async function loopMultiplayer(c, ativo) {
    let feitas = 0;
    while (ativo()) {
      const j = c.jogo = (await pegarJogo(c.frame).catch(() => null)) || c.jogo;
      const meta = Math.max(0, +cc(c, 'multiVezes') || 0), sl = j.salas;
      if (meta && feitas >= meta) { status(c, `Multiplayer: ${feitas} mapa(s) feito(s) ✔`); return; }
      if (!sl) { await dorme(3000); continue; }
      if ((sl.multiCopyMaxCount | 0) > 0 && (sl.multiCopyCount | 0) <= 0) { status(c, `Multiplayer: sem entradas hoje (${feitas} feito(s) agora)`); return; }
      try { await etapaMultiplayer(c, ativo, 'multiRepetirMapa', true); feitas++; placar(c).v = feitas; }
      catch (e) { status(c, 'Multiplayer: ' + (e.message || e)); return; }
      await dorme(3000);
    }
    status(c, 'Parado');
  }
  // Botão próprio do Caminho da Glória: só ele, até o piso 15. Se a luta não começar ou a conta recarregar, tenta de novo (3 vezes)
  async function loopGloria(c, ativo) {
    for (let falhas = 0; ativo();) {
      const j = c.jogo = (await pegarJogo(c.frame).catch(() => null)) || c.jogo;
      if (cena(j) === 'batalha') { status(c, 'Caminho da Glória: esperando a luta atual acabar'); await dorme(2000); continue; }
      if ((j.jogador.nivel | 0) < 15) { status(c, 'Caminho da Glória: só a partir do nível 15'); return; }
      try {
        if (!j._caminhoGloria) throw new Error('o jogo ainda não carregou');
        await irCastelo(j);
        if (!ativo()) break;
        await etapaGloria(c, ativo); marcarHoje(c, 'gloriaFim'); await irCastelo(j); return;
      } catch (e) {
        if (e instanceof JaFeito) { marcarHoje(c, 'gloriaFim'); status(c, 'Caminho da Glória: já fechado hoje ✔'); return; }
        status(c, 'Caminho da Glória: ' + (e.message || e));
        if (!ativo() || ++falhas >= 3) return;
        await dorme(5000);
      }
    }
    status(c, 'Parado');
  }
  // Labirinto e Abismo: varredura (sweepType 2) até o último andar + acelerar (payType 2 = vinculados)
  async function etapaTorre(c, indice) {
    const j = c.jogo; const mop = await modMopup(j, c.frame);
    const ti = j.torre.info(indice);
    const alvo = ti.maxIndex | 0; if (!alvo) throw new Error('torre indisponível');
    const r = j.socket.esperar(4425, 10000).catch(() => null);
    mop.enviarVarredura(j, 2, 1, ti.campaignId, 0, alvo, j.mopup.isDoubleProfit | 0);
    const pk = await r; const st = pk ? pk.msg.int(2) : 0;
    if (st === 13) throw new JaFeito('já feito hoje');
    if (st !== 1) throw new Error('não iniciou (código ' + st + ')');
    await dorme(1500);
    mop.enviarVarredura(j, 2, 2, 0, 0, 0, 1, false, false, 2); await dorme(3000);
    let t0 = Date.now();
    while (!j.mopup.mopupEnd && Date.now() - t0 < 120000) { mop.enviarVarredura(j, 2, 3); await dorme(5000); }
    mop.enviarVarredura(j, 2, 4); await dorme(1200);
    try { j._fecharJanela('mopup'); } catch (_) {}
  }


  // Caminho da Glória: se o jogo oferecer pular pisos, aceita; depois luta piso por piso até o 15 (ou até morrer).
  // 9624: op0 pedir dados · op7 pular (1 = sim) · op3 tipo 0 baú grátis · op5 comprar bênção com estrelas · op9 trocar bênçãos (vezes grátis) · op6 prêmio de pontos
  // op8 0/1 = pronto para lutar / recolhendo prêmio · op1 lutar. Nunca usa reviver (op2) nem os outros baús (op3 tipos 1 a 5): gastam diamantes.
  const PISOS_GLORIA = 15;
  async function etapaGloria(c, ativo = () => true) {
    const j = c.jogo, g = j._caminhoGloria, m = g.model;
    const ate = async (ok, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (ok()) return true; await dorme(250); } return !!ok(); };
    const pedir = async () => { let veio = false; const solta = g.ouvir ? g.ouvir(() => { veio = true; }) : null; g.requestData(1); await ate(() => veio, solta ? 6000 : 1500); if (solta) solta(); return veio; };
    if (g.carregarTabelas) { try { await g.carregarTabelas(); } catch (_) {} }
    if (!await pedir() && g.ouvir) throw new Error('o jogo não respondeu');
    if ((m.layer | 0) >= PISOS_GLORIA) { await premiosGloria(g); throw new JaFeito('já fechado hoje'); }
    if ((m.jumpLayer | 0) > 0) {
      const alvo = m.jumpLayer | 0; status(c, 'Caminho da Glória: pulando até o piso ' + alvo);
      g.skipLayer(1);
      if (!await ate(() => (m.jumpLayer | 0) <= 0, 8000)) { await pedir(); if ((m.jumpLayer | 0) > 0) throw new Error('o jogo não deixou pular os pisos'); }
      await dorme(1000); await recolherGloria(g, true);
    } else if (m.viewSate === 1) await recolherGloria(g, false);
    let msg = '';
    while ((m.layer | 0) < PISOS_GLORIA) {
      if (!ativo()) throw new Error('parou no piso ' + (m.layer | 0) + ' — continua depois');
      const antes = m.layer | 0;
      status(c, 'Caminho da Glória: lutando no piso ' + (antes + 1) + ' de ' + PISOS_GLORIA);
      m.viewSate = 0; await dorme(1000);   // avisa o servidor (op8 tipo 0), como o jogo faz ao fechar a janela de prêmios
      g.fight((m.difficulty | 0) || Math.min(3, Math.max(1, cc(c, 'gloriaDif') | 0)) || 2);
      if (!await esperaCena(j, 'batalha', 15000)) {
        await pedir(); if ((m.layer | 0) > antes) continue;
        if (antes > 0 && m.remainHp != null && +m.remainHp <= 0) { msg = 'parou no piso ' + antes + ': o personagem morreu'; break; }
        throw new Error('a luta do piso ' + (antes + 1) + ' não começou');
      }
      if (!await esperaCena(j, ['castelo', 'ceu'], 600000)) throw new Error('a luta do piso ' + (antes + 1) + ' demorou demais');
      await ate(() => (m.layer | 0) > antes, 5000); if ((m.layer | 0) <= antes) await pedir();
      if ((m.layer | 0) <= antes) { msg = 'perdeu no piso ' + (antes + 1) + ' — fechou ' + antes; break; }
      await dorme(800); await recolherGloria(g, false);
    }
    await premiosGloria(g);
    try { j._fecharJanela('gloryroad'); } catch (_) {}
    if (!msg) msg = 'fechou os ' + PISOS_GLORIA + ' pisos';
    status(c, 'Caminho da Glória: ' + msg); return { msg };
  }
  // baú grátis e bênçãos (pagas só com as estrelas ganhas no próprio Caminho). Depois de pular, a lista pode ser trocada algumas vezes de graça
  async function recolherGloria(g, pulou) {
    const m = g.model;
    if (m.canGetBox) { g.openBox(0); await dorme(1200); }
    for (let volta = 0; volta < 40; volta++) {
      for (let n = 0; n < 6; n++) {
        const l = (m.getBuffListData ? m.getBuffListData() : []).filter(b => !b.isPurchased && +b.Price > 0 && +b.Price <= (m.buffStar | 0)).sort((a, b) => b.Price - a.Price);
        if (!l.length) break;
        const estrelas = m.buffStar | 0; g.buyBuff(+l[0].TemplateId);
        const t0 = Date.now(); while (Date.now() - t0 < 4000 && (m.buffStar | 0) === estrelas) await dorme(200);
        if ((m.buffStar | 0) === estrelas) return;   // o servidor não aceitou: segue sem insistir
      }
      const vezes = m.buyBufferTimes | 0; if (!pulou || vezes <= 0 || (m.buffStar | 0) <= 0) return;
      g.refreshBuff(); const t0 = Date.now(); while (Date.now() - t0 < 4000 && (m.buyBufferTimes | 0) === vezes) await dorme(200);
      if ((m.buyBufferTimes | 0) === vezes) return;
    }
  }
  async function premiosGloria(g) {
    const m = g.model; if (!m.upgrades || !g.getScoreReward) return;
    for (const u of m.upgrades) if ((m.score | 0) >= +u.Data && +u.Data > 0 && !(m.scoreRewards || []).includes(+u.Grades)) { g.getScoreReward(+u.Grades); await dorme(600); }
  }
  // Fazenda: cuida (insetos, mato, animais), rega e colhe. Nos amigos, também revive as plantas mortas.
  // Os números das ações são os da janela da fazenda do jogo (15044). Nunca usa acelerar, melhorar nem limpar (gastam ou apagam).
  const FZ = { INSETO: 2, ERVA: 3, ACALMAR: 4, CURAR: 5, ALIMENTAR: 7, REVIVER: 8 };
  const FZ_NOME = { 2: 'insetos', 3: 'matos', 4: 'animais acalmados', 5: 'animais curados', 7: 'animais alimentados', 8: 'plantas revividas' };
  function lotesFazenda(j) {   // guarda o estado de cada lote que o servidor manda (plantação e pasto)
    if (j.__cyLotes) return j.__cyLotes;
    const G = j.__cyLotes = { fz: new Map(), vez: new Map() };
    const seg = s => { const t = Date.parse(String(s || '').replace(' ', 'T')); return isNaN(t) ? 0 : Math.floor(t / 1000); };
    const ler = e => {
      const dono = e.int(1), pos = e.int(3); if (!dono) return;
      if (!G.fz.has(dono)) G.fz.set(dono, new Map());
      const f = G.fz.get(dono), t = f.get(pos) || { pos, planta: 0, pronta: 0 }; f.set(pos, t);
      if (e.tem(4)) t.planta = e.int(4); if (e.tem(7)) t.pronta = seg(e.str(7));
      if (e.tem(11)) t.inseto = !!e.int(11); if (e.tem(12)) t.mato = !!e.int(12); if (e.tem(13)) t.triste = !!e.int(13);
      if (e.tem(14)) t.doente = !!e.int(14); if (e.tem(16)) t.fome = !!e.int(16);
    };
    j.socket.ao(4386, pk => { const id = pk.msg.int(1); G.fz.set(id, new Map()); for (const e of pk.msg.subs(8)) ler(e); G.vez.set(id, (G.vez.get(id) | 0) + 1); });
    j.socket.ao(4387, pk => { for (const e of pk.msg.subs(8)) ler(e); });
    return G;
  }
  function loteMorto(j, t) {
    if (!t.planta || t.pos >= 1000 || !t.pronta) return false;
    const m = j.mochila && j.mochila.template(t.planta); if (!m) return false;
    return Math.floor(j.jogador.horaServidor / 1000) > t.pronta + (+m.Property1 || 0) * 60;
  }
  function acaoDoLote(j, t, minha) {   // mesma ordem do jogo; planta morta da própria conta só pode ser limpa (apagada), então fica
    if (!t.planta) return 0;
    if (loteMorto(j, t)) return minha ? 0 : FZ.REVIVER;
    if (t.pos < 1000) return t.inseto ? FZ.INSETO : t.mato ? FZ.ERVA : 0;
    return t.fome ? FZ.ALIMENTAR : t.doente ? FZ.CURAR : t.triste ? FZ.ACALMAR : 0;
  }
  async function etapaFazenda(c) {
    const j = c.jogo; const E = j.Escritor; const s2 = j.socket; const eu = j.jogador.id;
    const fz = j.fazenda; const arv = j.arvore; const G = lotesFazenda(j);
    const segue = () => !c.ativo || c.ativo();
    const colherTudo = id => s2.enviar(15044, new E().int(2, id).int(3, 25).fim());
    const colherPasto = id => s2.enviar(15044, new E().int(2, id).int(3, 26).fim());
    const operar = (id, op, pos) => s2.enviar(15044, new E().int(2, id).int(3, op).int(4, pos).int(5, 0).int(6, 0).int(7, 0).fim());
    const cuidar = cc(c, 'fazendaCuidar') !== false; const feito = {}; let recusadas = 0;
    const abrir = async id => {   // pede a fazenda e espera ela chegar
      const v = G.vez.get(id) | 0; s2.enviar(15044, new E().int(2, id).int(3, 0).fim());
      for (let i = 0; i < 16 && (G.vez.get(id) | 0) === v; i++) await dorme(250);
      return (G.vez.get(id) | 0) !== v;
    };
    const cuidarDe = async id => {   // repete porque um lote pode ter inseto e mato; uma ação que não resolve não é tentada de novo
      const tentei = new Set();
      for (let volta = 0; volta < 4 && segue(); volta++) {
        const fila = [...(G.fz.get(id) || new Map()).values()].map(t => [t, acaoDoLote(j, t, id === eu)]).filter(([t, op]) => op && !tentei.has(op + '|' + t.pos));
        if (!fila.length) return;
        for (const [t, op] of fila) { if (!segue()) return; tentei.add(op + '|' + t.pos); operar(id, op, t.pos); await dorme(450); }
        if (!await abrir(id)) return;
        for (const [t, op] of fila) { const n = (G.fz.get(id) || new Map()).get(t.pos); if (n && acaoDoLote(j, n, id === eu) === op) recusadas++; else feito[op] = (feito[op] | 0) + 1; }
      }
    };
    const resumo = extra => { const l = Object.keys(feito).map(op => feito[op] + ' ' + FZ_NOME[op]); return 'Fazenda: ' + (l.length ? l.join(', ') : 'nada para cuidar') + (recusadas ? ' · ' + recusadas + ' que o jogo não aceitou' : '') + (extra ? ' · ' + extra : ''); };
    // minha fazenda: primeiro cuida, porque inseto e mato impedem a colheita
    await abrir(eu); if (cuidar) await cuidarDe(eu); if (!segue()) return resumo();
    try {
      const minha = arv && (arv.info ? arv.info(eu) : arv.atual);
      if (minha && minha.canPick && arv.colher) { arv.colher(0); await dorme(800); }
      else if (minha && minha.canWater && arv.regar) { arv.regar(eu); await dorme(500); }
    } catch (_) {}
    colherTudo(eu); await dorme(900); colherPasto(eu); await dorme(900);
    const mortas = [...(G.fz.get(eu) || new Map()).values()].filter(t => loteMorto(j, t)).length;
    const aviso = mortas ? mortas + ' planta(s) sua(s) morta(s): só um amigo pode reviver' : '';
    // amigos
    if (cc(c, 'fazendaAmigos') === false) return resumo(aviso);
    const soc = j.social; const lista = soc ? (Array.isArray(soc.listaAmigos) ? soc.listaAmigos : soc.amigos instanceof Map ? [...soc.amigos.values()] : []) : [];
    const amigos = lista.filter(a => a && (a.relation === 1 || a.relation == null) && a.userId && a.userId !== eu).map(a => a.userId);
    if (!amigos.length) return resumo('sem amigos na lista');
    if (fz && fz.pedirEstadosAmigos) { fz.pedirEstadosAmigos(amigos); await dorme(1800); }
    const est = id => (fz && fz.estados && fz.estados.get(id)) || null;
    const bicho = id => { try { const b = fz.brutos && fz.brutos.get(id); return !!b && [7, 8, 9].some(k => b.int(k)); } catch (_) { return false; } };
    const precisa = (id, e) => cuidar && (!e || e.canWorm || e.canWeed || e.canRevive || bicho(id));
    const alvos = amigos.filter(id => { const e = est(id); return !e || e.canSteal || e.canGivePower || e.canPastureSteal || precisa(id, e); });
    let n = 0;
    for (const id of alvos) {
      if (!segue()) break;
      const e = est(id), colhe = !e || e.canSteal, rega = !e || e.canGivePower, pasto = !e || e.canPastureSteal, trata = precisa(id, e);
      n++; status(c, `Fazenda dos amigos: ${n} de ${alvos.length}`);
      if (!await abrir(id)) continue;
      if (trata) await cuidarDe(id);
      if (!segue()) break;
      try { if (rega && arv && arv.regar) { arv.regar(id); await dorme(500); } } catch (_) {}
      if (colhe || feito[FZ.REVIVER]) { colherTudo(id); await dorme(700); }
      if (pasto) { colherPasto(id); await dorme(600); }
    }
    await abrir(eu);
    return resumo([n + ' amigo(s) visitado(s)', aviso].filter(Boolean).join(' · '));
  }
  // Planos (missão diária: 1 julgamento). Usa o explorador do Bot de Planos: em cada plano aberto passa pelos
  // pisos liberados (1º, 2º…5º — nunca as salas do olho), anda pelo mapa até achar um Julgamento, luta e escolhe a carta.
  async function etapaPlanos(c) {
    const j = c.jogo; const P = await importar(c, 'castelo/planos_modelo.js');
    if (tarefaFeita(j, 42) === true) throw new JaFeito('já completo');
    const B = await criarBotPlanos(j, P, { protetor: false, parado: () => !!(c.ativo && !c.ativo()), log: (...a) => { status(c, 'Diárias → Planos: ' + a.join(' ')); console.info('[planos diária]', c.nome, ...a); } });
    let feito = false;
    try {
      const planos = await B.lista();
      if (!planos.length) throw new Error('nenhum plano aberto');
      for (const pl of planos) {
        if (feito) break;
        const base = pl.planesId * 100;
        const ativos = new Set((pl.planesLayerList || []).filter(l => l.isActived).map(l => l.layerId));
        const pisos = [base + 1, base + 4, base + 5, base + 6, base + 7].filter(id => id === base + 1 || ativos.has(id));
        for (const layer of pisos) {
          if (feito || (c.ativo && !c.ativo())) break;
          try {
            await B.entrar(pl.planesId, layer);
            if (B.W().layerId !== layer) continue;
            B.log('procurando julgamento no piso', layer - base === 1 ? 1 : layer - base - 2);
            const missaoOk = () => tarefaFeita(j, 42) === true;
            const alvo = await B.explorarAte([P.EV.MONSTRO], 250, null, { semTesouros: true, pararNoJulgamento: true, parar: missaoOk });
            if (B.julgamentos() > 0 || missaoOk()) { feito = true; break; }      // já lutou com um abrindo caminho
            if (!alvo) continue;
            const l0 = B.lutas(); await B.pisarEm(alvo);
            if (B.lutas() > l0) feito = true;
            else if (await esperaCena(j, 'batalha', 10000)) { await B.depoisDaLuta(); feito = true; }
          } catch (e) { console.info('[planos diária] piso', layer, e.message); }
        }
      }
    } finally { try { await B.sair(); } catch (_) {} }
    if (!feito) throw new Error('nenhum julgamento encontrado nos pisos dos planos abertos');
  }


  // ---------- Diárias: faz em sequência o que estiver disponível ----------
  // Horários PvP informados: Coliseu 09–11 e 21–23 · Arena 11–13 e 19–21.
  const JANELAS_PVP = [[9, 11, 'Coliseu'], [11, 13, 'Arena'], [19, 21, 'Arena'], [21, 23, 'Coliseu']];
  const pvpAgora = () => { const h = new Date().getHours(); const x = JANELAS_PVP.find(([a, b]) => h >= a && h < b); return x ? x[2] : null; };
  async function loopDiarias(c, ativo) {
    const j = c.jogo;
    // [rótulo, chave do registro diário (null = sempre checar), disponível?, execução]
    const etapas = [
      ['Bar da Fantasia', 'bar', () => true, etapaBar, [46]],
      ['Arredores', null, () => { const m = j.arqueologia || {}; return (j.jogador.nivel | 0) >= 15 && (((m.comprados | 0) + 30 - (m.explorados | 0)) > 0 || (cc(j.jogador.id, 'arredoresMobs') && mobsFaltam(c) > 0)); }, loopArredores],
      ['Campanha (energia)', null, () => (j.jogador.fadiga | 0) >= 20 || j.mopup.isMopup, loopCampanha],
      ['Missões de recompensa', 'recompensa', () => true, etapaRecompensa, [24]],
      ['Missões de ciclo', 'ciclo', () => !(c.__piloto && pilotoFaz(c.id, 'ciclo')), etapaCiclo, [56]],
      ['Labirinto', 'labirinto', () => !!j.torre && (j.torre.info(0).maxIndex | 0) > 0, c2 => etapaTorre(c2, 0), [23]],
      ['Abismo', 'abismo', () => !!j.torre && (j.torre.info(1).maxIndex | 0) > 0, c2 => etapaTorre(c2, 1)],
      ['Guilda (contribuição e bênção)', 'guilda', () => temGuilda(j), etapaGuilda, [12, 59]],
      ['Campanha da guilda', 'campGuilda', () => temGuilda(j), etapaCampanhaGuilda],
      ['Multiplayer (Portal dos Heróis)', 'multi', () => (j.jogador.nivel | 0) >= 20 && !!j.salas, etapaMultiplayer, [5]],
      ['Caminho da Glória (até o piso 15)', 'gloriaFim', () => (j.jogador.nivel | 0) >= 15 && !!j._caminhoGloria, etapaGloria],
      ['Planos: 1 julgamento (missão diária)', 'planos', () => !!j.planos, etapaPlanos, [42]],
      ['Fazenda (colher)', 'fazenda', () => !!j.fazenda, etapaFazenda],
      ['Chefão Global', null, () => j.chefeMundial.aberto(), loopChefaoUmaVez],
    ];
    if (c.__piloto) for (const n of ['Arredores', 'Campanha (energia)', 'Chefão Global', 'Fazenda (colher)']) { const i = etapas.findIndex(e => e[0] === n); if (i >= 0) etapas.splice(i, 1); }
    // resumo estruturado: { nome, est: 'espera'|'rodando'|'ok'|'hoje'|'na'|'erro', msg }
    estado.resumo = estado.resumo || {};
    const resumo = estado.resumo[c.id] = etapas.map(([nome]) => ({ nome: typeof nome === 'function' ? nome() : nome, est: 'espera', msg: '' }));
    for (let i = 0; i < etapas.length; i++) {
      const [, chave, disponivel, fn, tipos] = etapas[i]; const it = resumo[i];
      if (!ativo()) { it.est = 'parado'; continue; }
      // a lista de atividades do jogo manda: completa → pula; incompleta → faz, mesmo que o painel tenha marcado antes
      const lista = tipos && tipos.length ? tipos.map(t => tarefaFeita(j, t)) : [];
      const listaOk = lista.length && lista.every(x => x !== null);
      if (listaOk && lista.every(Boolean)) { it.est = 'hoje'; it.msg = 'já completo na lista de atividades'; if (chave) marcarHoje(c, chave); desenhar(); continue; }
      if (!listaOk && chave && feitoHoje(c, chave)) { it.est = 'hoje'; it.msg = 'já feito hoje'; desenhar(); continue; }
      let ok = false; try { ok = !!fn && disponivel(); } catch (_) {}
      if (!ok) { it.est = 'na'; it.msg = 'não disponível agora'; desenhar(); continue; }
      it.est = 'rodando'; status(c, 'Diárias → ' + it.nome);
      const t0 = Date.now();
      try { const fim = await fn(c, ativo); if (chave) marcarHoje(c, chave); it.est = 'ok'; it.msg = (fim && fim.msg ? fim.msg + ' · ' : '') + 'feito em ' + Math.max(1, Math.round((Date.now() - t0) / 1000)) + 's'; console.info('[painelLR]', c.nome, it.nome, 'ok'); }
      catch (e) {
        if (e instanceof JaFeito) { it.est = 'hoje'; it.msg = 'já feito hoje'; if (chave) marcarHoje(c, chave); }
        else { it.est = 'erro'; it.msg = e.message || String(e); console.warn('[painelLR]', c.nome, it.nome, e); }
      }
      desenhar();
      await irCastelo(j);
    }
    const n = k => resumo.filter(r => r.est === k).length;
    status(c, `Diárias concluídas · ${n('ok')} feitas agora · ${n('hoje')} já feitas · ${n('erro')} com erro`);
    placar(c).fim = true;
    if ([...estado.placar.values()].filter(p => p.modo === 'diarias').every(p => p.fim) && rodandoModo('diarias')) { for (const [id, r] of [...porConta]) if (r.modo === 'diarias') porConta.delete(id); atualizarModo(); desenhar(); toast('Diárias concluídas nas contas escolhidas.'); }
  }
  // Chefão dentro das diárias: entra, luta e segue (não fica esperando o próximo).
  async function loopChefaoUmaVez(c, ativo) {
    let feito = false; const ativoUmaVez = () => ativo() && !feito;
    const j = c.jogo; const espera = j.socket.esperar(4103, 600000).then(() => { feito = true; }).catch(() => { feito = true; });
    loopChefao(c, ativoUmaVez); await espera;
  }


  // ---------- Contador das minas dos planos (sem abrir a janela "prêmio do plano de minas") ----------
  // 9527 op 30 → resposta 4978 → jogo.planos.planesResourceList
  const minasEstado = { contas: new Map(), lido: 0 };
  async function atualizarMinas() {
    for (const c of await contas()) {
      try {
        const P = await importar(c, 'castelo/planos_modelo.js');
        // lista de planos (mesma ordem do transmissor) para dar nome e posição
        c.jogo.planos.planesInfoList = null; P.enviarPlanos(c.jogo, P.OP.LISTA);
        for (let i = 0; i < 30 && !Array.isArray(c.jogo.planos.planesInfoList); i++) await dorme(150);
        const planos = new Map((c.jogo.planos.planesInfoList || []).map((p, i) => [p.planesId, { pos: i + 1, nome: (P.tplPlano(c.jogo, p.planesTemId) || {}).PlanesName || 'Plano' }]));
        P.enviarPlanos(c.jogo, 30); await dorme(1200);
        const lista = (c.jogo.planos.planesResourceList || []).map(m => {
          const ev = P.tplEvento(c.jogo, m.eventId) || {};
          const pl = planos.get(Math.floor(m.layerId / 100)) || { pos: '?', nome: 'Plano ' + Math.floor(m.layerId / 100) };
          return { elite: /elite/i.test(ev.Name || ''), plano: Math.floor(m.layerId / 100), nomePlano: pl.nome, posPlano: pl.pos, andar: m.layerId % 100,
                   coletar: m.canGetCount | 0, prox: Date.now() + m.nextRewardTime * 1000, fim: Date.now() + m.totalLeftTime * 1000 };
        });
        minasEstado.contas.set(c.id, { nome: c.nome, lista });
      } catch (e) { console.warn('[painelLR] minas', c.nome, e); }
    }
    minasEstado.lido = Date.now(); desenharMinas();
  }
  // Coleta todas as minas de todas as contas (9527 op 31 [layerId,x,y]) — igual ao botão da janela, sem entrar no plano
  let coletando = false;
  async function coletarMinas(silencioso) {
    if (coletando) return; coletando = true; let total = 0, contasN = 0;
    try {
      for (const c of await contas()) {
        try {
          const P = await importar(c, 'castelo/planos_modelo.js');
          P.enviarPlanos(c.jogo, P.OP.MINAS); await dorme(1200);
          let n = 0;
          for (const m of c.jogo.planos.planesResourceList || []) {
            if ((m.canGetCount | 0) <= 0) continue;
            P.enviarPlanos(c.jogo, P.OP.COLETAR, [m.layerId, m.x, m.y]); n += m.canGetCount | 0; await dorme(600);
          }
          if (n) { total += n; contasN++; }
        } catch (e) { console.warn('[painelLR] coletar minas', c.nome, e); }
      }
    } finally { coletando = false; }
    if (total || !silencioso) toast(total ? `Minas: ${total} coleta(s) em ${contasN} conta(s).` : 'Nenhuma mina com prêmio para coletar agora.');
    await atualizarMinas();
  }
  setInterval(() => { if (cfg.minasAuto) coletarMinas(true); }, 10 * 60e3);

  const mmss = ms => { ms = Math.max(0, ms / 1000 | 0); const h = ms / 3600 | 0, m = (ms % 3600) / 60 | 0, s2 = ms % 60;
    return (h ? h + 'h' : '') + String(m).padStart(h ? 2 : 1, '0') + 'm' + (h ? '' : String(s2).padStart(2, '0') + 's'); };

  // Bot de Planos — fase 1: abrir plano médio, explorar o 1º piso até o olho, checar a mina.
  // Uso (na página): await window.__botPlanos(jogo, modPlanos, {log})
  const criarBotPlanos = async function (j, P, opt = {}) {
    const log = opt.log || ((...a) => console.info('[botPlanos]', ...a));
    const pm = j.planos;
    const dorme = ms => new Promise(r => setTimeout(r, ms));
    const cena = () => (j.cena && j.cena.raiz && j.cena.raiz.name) || '';
    const tipoEv = c => { const ev = c && c.eventId ? P.tplEvento(j, c.eventId) : null; return ev ? +ev.EventType : 0; };
    const nomeEv = c => { const ev = c && c.eventId ? P.tplEvento(j, c.eventId) : null; return ev ? ev.Name : ''; };
    const W = () => pm.planesWarInfo;
    const grade = () => W().gridArr || [];
    const celula = (x, y) => grade().find(c => c.x === x && c.y === y);
    const tamanho = () => { const cam = P.tplCamada(j, W().layerTempId); return (cam && cam.Size || '10_10').split('_').map(Number); };
    // Tipos (pela quantidade de pisos do plano). Índices de piso = layerId - planesId*100, na ordem da tabela PlanesLayer:
    //  5 pisos (atual/secundário): 1 = 1º piso, 3 = olho do 1º piso
    // 11 pisos (baixo/médio): 1, 2 chave, 3 olho, 4-7 = pisos 2-5 (5→6 é de ouro), 9 = olho do 5º piso
    // 17 pisos (grande): igual até 7 (olho 9), depois 10/11 → 12 (11→12 de ouro) → 13 → 15, 16 = olho do 15
    const TIPOS_PLANO = {
      atual:  { nome: 'atual',  itens: [2131073, 2131074, 2131075, 2131076, 2131077, 2131078] },
      baixo:  { nome: 'baixo',  itens: [2131079, 2131080, 2131081, 2131082, 2131083, 2131084] },
      medio:  { nome: 'médio',  itens: [2131085, 2131086, 2131087, 2131088, 2131089, 2131090] },
      grande: { nome: 'grande', itens: [2131091, 2131092, 2131093, 2131094, 2131095, 2131096] },
    };
    const ITENS_MEDIO = TIPOS_PLANO.medio.itens;
    function layout(nPisos) {
      if (nPisos <= 5) return { olhos: [{ de: 1, sala: 3 }], cadeia: [1], ouro: [] };
      if (nPisos <= 11) return { olhos: [{ de: 1, sala: 3 }, { de: 7, sala: 9 }], cadeia: [1, 4, 5, 6, 7], ouro: [5] };
      return { olhos: [{ de: 1, sala: 3 }, { de: 7, sala: 9 }, { de: 15, sala: 16 }], cadeia: [1, 4, 5, 6, 7, 10, 11, 12, 13, 15], ouro: [5, 11] };
    }
    const nPisosDe = pl => (pl && pl.planesLayerList && pl.planesLayerList.length) || 11;
    const TRANSMISSORES = { normal: [61, 62], ouro: [71, 72], secundario: [91, 92], olho: [8] };
    const MINA_ELITE = /elite/i;

    async function lista() {
      pm.planesInfoList = null; P.enviarPlanos(j, P.OP.LISTA);
      const t0 = Date.now(); while (Date.now() - t0 < 6000 && !Array.isArray(pm.planesInfoList)) await dorme(150);
      return pm.planesInfoList || [];
    }
    async function esperarPos(x, y, ms = 6000) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { const w = W(); if (w.posX === x && w.posY === y) return true; if (cena() === 'batalha') return false; await dorme(50); }
      return false;
    }
    // passável: conhecido, aberto, sem parede/evento (eventos só quando são o alvo)
    const TESOUROS = [10, 11, 15]; const coletados = new Set();
    // opção: conquistar o Protetor de cada piso (derrotar = ocupar a camada). Desligado: só luta se for a única passagem.
    const ALVOS_EXTRAS = TESOUROS;   // a torre tem função própria: dominar()
    const TORRES = [14, 12];         // protetor do piso / chefe do piso
    let lutouTorre = false;
    const PASSAVEIS = [10, 11, 15, 998];   // baú de prata, tesouros perdidos e a base de entrada: pode pisar
    // No jogo só a PAREDE (-1) fecha o caminho: dá para andar por cima de julgamento, comerciante e portal sem ativar.
    // Se o servidor recusar um desses passos, volta ao jeito antigo (lutar para abrir caminho).
    let atravessa = true;
    const livre = c => c && (!c.eventId || PASSAVEIS.includes(tipoEv(c)) || (atravessa && tipoEv(c) !== -1));
    const vizinhos = (x, y) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];

    // BFS pelos quadrados conhecidos e livres; devolve {dist, pai}
    function bfs() {
      const w = W(); const [Wd, Hd] = tamanho();
      const ini = w.posX + ',' + w.posY; const dist = new Map([[ini, 0]]); const pai = new Map(); const fila = [[w.posX, w.posY]];
      while (fila.length) {
        const [x, y] = fila.shift();
        for (const [nx, ny] of vizinhos(x, y)) {
          if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
          const k = nx + ',' + ny; if (dist.has(k)) continue;
          const c = celula(nx, ny); if (!livre(c)) continue;
          dist.set(k, dist.get(x + ',' + y) + 1); pai.set(k, x + ',' + y); fila.push([nx, ny]);
        }
      }
      return { dist, pai };
    }
    function caminho(pai, alvo) { const r = []; let k = alvo; while (pai.has(k)) { r.unshift(k.split(',').map(Number)); k = pai.get(k); } return r; }

    // Anda quadrado por quadrado (o jogo recusa clique longe depois de pular de piso pelo mapa).
    // Cada passo: ANDAR [de x,y, para x,y]. Ao chegar no destino: ANDAR [x,y] (é isso que ativa evento/transmissor).
    async function umPasso(x, y) {
      if ((opt.parado ? opt.parado() : window.__botParar)) throw new Error('parado');
      const w = W(); const de = [w.posX, w.posY];
      P.enviarPlanos(j, P.OP.ANDAR, [de[0], de[1], x, y]);
      const t0 = Date.now();
      while (Date.now() - t0 < 4000) { if (W().posX === x && W().posY === y) return true; if (cena() === 'batalha') return false; await dorme(40); }
      return false;
    }
    async function chegar() {
      const w = W(); const c0 = celula(w.posX, w.posY), ev0 = c0 && c0.eventId; P.enviarPlanos(j, P.OP.ANDAR, [w.posX, w.posY]);
      // até 900 ms, mas sai assim que o servidor responde: luta, janela de evento ou o quadrado mudou
      if (!ev0) { if (await esperarCena('batalha', 200)) { log('luta'); await depoisDaLuta(); } return; }   // quadrado vazio: não há o que ativar
      const t0 = Date.now(); await dorme(120);
      while (Date.now() - t0 < 900) { if (cena() === 'batalha' || [...j.janelas.keys()].includes('planos:evento')) break; const c1 = celula(w.posX, w.posY); if (ev0 && (!c1 || c1.eventId !== ev0)) break; await dorme(50); }
      if (cena() === 'batalha' || await esperarCena('batalha', 250)) { log('luta'); await depoisDaLuta(); }
    }
    async function passo(x, y, ativar = false) {
      const w = W(); if (w.posX === x && w.posY === y) { if (ativar) await chegar(); return true; }
      const { dist, pai } = bfs();
      let rota;
      if (dist.has(x + ',' + y)) rota = caminho(pai, x + ',' + y);
      else { // destino com evento: vai até um vizinho livre e dá o último passo
        const viz = vizinhos(x, y).map(([a, b]) => a + ',' + b).filter(k => dist.has(k)).sort((a, b) => dist.get(a) - dist.get(b))[0];
        if (viz === undefined) return false;
        rota = [...caminho(pai, viz), [x, y]];
      }
      for (const [px, py] of rota) {
        const q = celula(px, py), evento = q && q.eventId && !PASSAVEIS.includes(tipoEv(q));
        if (!await umPasso(px, py)) {
          if (cena() === 'batalha') { log('luta no caminho'); await depoisDaLuta(); }
          else if (evento && atravessa) { atravessa = false; log('não deu para passar por', nomeEv(q), '— abrindo caminho com luta'); }
          return false;
        }
      }
      const fim = celula(x, y); if (!ativar && fim && fim.eventId && !PASSAVEIS.includes(tipoEv(fim))) return true;   // só de passagem: não ativa
      await chegar();
      return true;
    }
    async function depoisDaLuta() {
      nLutas++;
      await esperarCena('planos', 300000);
      // a carta do prêmio aparece logo depois da volta; espera ela (até 1,5 s) em vez de 2 s fixos
      for (let i = 0; i < 30 && !([...j.janelas.keys()].includes('planos:evento')); i++) await dorme(50);
      if ([...j.janelas.keys()].includes('planos:evento')) { P.enviarPlanos(j, P.OP.CARTA, [2, 1]); for (let i = 0; i < 25 && [...j.janelas.keys()].includes('planos:evento'); i++) await dorme(60); await dorme(250); try { j._fecharJanela('planos:evento'); } catch (_) {} }
      else await dorme(300);
    }
    async function irPor(pontos) { if (!pontos.length) return true; const [x, y] = pontos[pontos.length - 1]; return passo(x, y); }
    async function pisarEm(c) { if (TORRES.includes(tipoEv(c))) lutouTorre = true; return passo(c.x, c.y, true); }

    // Explora até achar um evento dos tipos pedidos; evita julgamentos.
    let julgamentosLutados = 0, nLutas = 0; const varridos = new Map();
    async function explorarAte(tipos, limiteEnergia = 300, preferir = null, opcoes = {}) {
      const e0 = pm.energyLeft; const semAndar = new Map(); let seguidas = 0, reentrou = false;
      for (let iter = 0; iter < 200; iter++) {
        if (cena() !== 'planos') throw new Error('saiu do plano');
        if (opcoes.parar && opcoes.parar()) return null;
        const alvo = grade().find(c => tipos.includes(tipoEv(c)));
        let { dist, pai } = bfs();
        // tesouros visíveis: coleta todos (pode abrir batalha — prêmio especial — normal)
        const tesouro = !opcoes.semTesouros && (opcoes.comTesouros || !tipos.includes(P.EV.MINA)) && grade().filter(c => ALVOS_EXTRAS.includes(tipoEv(c)) && !coletados.has(c.x + ',' + c.y + ',' + W().layerId))
          .map(c => ({ c, d: Math.min(...vizinhos(c.x, c.y).map(([a, b]) => dist.get(a + ',' + b) ?? 1e9), dist.get(c.x + ',' + c.y) ?? 1e9) }))
          .filter(o => o.d < 1e9).sort((a, b) => a.d - b.d)[0];
        if (tesouro) {
          coletados.add(tesouro.c.x + ',' + tesouro.c.y + ',' + W().layerId);
          log(tipoEv(tesouro.c) === 14 ? 'conquistando' : 'coletando', nomeEv(tesouro.c), 'em', tesouro.c.x, tesouro.c.y);
          await pisarEm(tesouro.c); if (cena() === 'batalha') await depoisDaLuta();
          if (opcoes.parar && opcoes.parar()) return null;
          continue;
        }
        if (alvo && opcoes.varrer) {
          // sala do olho: antes de ir à mina, descobre os quadrados escondidos (podem ter baús)
          const [Wv, Hv] = tamanho(); let fr = null;
          for (const [k, d] of dist) { if (d === 0) continue; const [x, y] = k.split(',').map(Number);
            if (vizinhos(x, y).some(([nx, ny]) => nx >= 0 && ny >= 0 && nx < Wv && ny < Hv && !celula(nx, ny)) && (!fr || d < fr.d)) fr = { d, x, y }; }
          if (fr && (varridos.get(W().layerId) || 0) < 12) { varridos.set(W().layerId, (varridos.get(W().layerId) || 0) + 1); await passo(fr.x, fr.y); continue; }
        }
        if (alvo) {
          // chegar num vizinho livre do alvo e pisar nele
          const viz = vizinhos(alvo.x, alvo.y).map(([x, y]) => x + ',' + y).filter(k => dist.has(k)).sort((a, b) => dist.get(a) - dist.get(b))[0];
          if (viz !== undefined) { await irPor(caminho(pai, viz)); return alvo; }
        }
        // fronteira: quadrado visto, livre e alcançável que tenha vizinho ainda desconhecido
        const [Wd, Hd] = tamanho(); let melhor = null;
        for (const [k, d] of dist) {
          if (d === 0) continue;
          const [x, y] = k.split(',').map(Number);
          const desconhecidos = vizinhos(x, y).filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < Wd && ny < Hd && !celula(nx, ny)).length;
          if (!desconhecidos || (semAndar.get(k) || 0) >= 2) continue;
          const custo = d - desconhecidos * 0.6 + (preferir ? preferir(x, y, Wd, Hd) : 0);
          if (!melhor || custo < melhor.custo) melhor = { custo, x, y };
        }
        if (!melhor) {
          // caminho fechado: luta com o julgamento mais perto que abre passagem (só nesse caso)
          const js = grade().filter(c => [2, 14].includes(tipoEv(c)))   // julgamento ou protetor
            .map(c => ({ c, viz: vizinhos(c.x, c.y).map(([x, y]) => x + ',' + y).filter(k => dist.has(k)).sort((a, b) => dist.get(a) - dist.get(b))[0] }))
            .filter(o => o.viz !== undefined).sort((a, b) => dist.get(a.viz) - dist.get(b.viz));
          if (!js.length) throw new Error('nada mais para explorar');
          log('caminho fechado: lutando com', nomeEv(js[0].c), 'em', js[0].c.x, js[0].c.y);
          const eraJulgamento = tipoEv(js[0].c) === 2;   // lido antes: depois da luta o quadrado some
          const l1 = nLutas; await pisarEm(js[0].c);
          if (nLutas > l1 || await esperarCena('batalha', 8000)) { if (eraJulgamento) julgamentosLutados++; if (cena() === 'batalha') await depoisDaLuta(); }   // antes ficava 8 s parado depois de cada luta
          if (opcoes.pararNoJulgamento && julgamentosLutados) return js[0].c;
          if (opcoes.parar && opcoes.parar()) return js[0].c;
          continue;
        }
        if (e0 - pm.energyLeft > limiteEnergia) throw new Error('limite de energia do piso atingido');
        const p0 = W().posX + ',' + W().posY, l0 = nLutas;
        if (!await passo(melhor.x, melhor.y) && nLutas === l0 && p0 === W().posX + ',' + W().posY) {
          // o servidor não deixou andar: antes o bot insistia no mesmo quadrado por uns 12 minutos
          const k = melhor.x + ',' + melhor.y; semAndar.set(k, (semAndar.get(k) || 0) + 1);
          if (++seguidas >= 3) {
            if (reentrou) throw new Error('o personagem não anda neste piso');
            reentrou = true; seguidas = 0; semAndar.clear(); const lid = W().layerId;
            log('o personagem não anda — saindo e entrando de novo no plano'); await sair(); await entrar(Math.floor(lid / 100), lid);
          }
        } else seguidas = 0;
        await dorme(60);
      }
      throw new Error('exploração não terminou');
    }
    async function esperarCena(n, ms = 300000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (cena() === n) return true; await dorme(ms <= 1000 ? 50 : 200); } return cena() === n; }
    async function pisar(c) { await pisarEm(c); await dorme(250); }
    async function entrar(planesId, layerId) {
      // se está dentro de OUTRO plano, sai antes de transmitir
      if (cena() === 'planos' && Math.floor((W().layerId | 0) / 100) !== planesId) await sair();
      if (cena() !== 'planos') { P.enviarPlanos(j, P.OP.TRANSMITIR, [planesId]); await esperarCena('planos', 20000); await dorme(1500); }
      if (layerId && W().layerId !== layerId) { P.enviarPlanos(j, P.OP.CAMADA, [layerId]); for (let i = 0; i < 60 && W().layerId !== layerId; i++) await dorme(60); await dorme(400); }
    }

    async function sair() { if (cena() === 'planos') { try { j._fecharJanela('planos:evento'); } catch (_) {} j.cena.sairDoPlano(); await esperarCena('castelo', 15000); } }

    async function abrirPlano(tipo = 'medio') {
      const T = TIPOS_PLANO[tipo] || TIPOS_PLANO.medio;
      const antes = new Set((await lista()).map(p => p.planesId));
      if (antes.size >= (pm.maxPlanesCount || 2)) throw new Error('limite de planos abertos');
      const it = j.mochila.geral().find(i => T.itens.includes(i.templateId));
      if (!it) throw new Error('sem Coordenações do Plano ' + T.nome + ' na bolsa');
      log('abrindo', (j.mochila.template(it.templateId) || {}).TemplateName);
      j.socket.enviar(5006, new (j.Escritor)().int(1, it.pos | 0).int(2, 1).int(3, 1).string(4, '').int(5, 0).fim());
      await dorme(1500);
      const novo = (await lista()).find(p => !antes.has(p.planesId));
      if (!novo) throw new Error('plano não abriu');
      return novo;
    }
    const abrirPlanoMedio = () => abrirPlano('medio');

    // sala do olho: varre e coleta os baús (prata, tesouros perdidos…) e só então devolve a mina
    async function minaDaSalaDoOlho() {
      const mina = await explorarAte([P.EV.MINA], 120, null, { comTesouros: true, varrer: true });
      // um último olhar: baú que apareceu no caminho
      const resta = grade().filter(c => TESOUROS.includes(tipoEv(c)) && !coletados.has(c.x + ',' + c.y + ',' + W().layerId));
      if (resta.length) return explorarAte([P.EV.MINA], 60, null, { comTesouros: true });
      return mina;
    }
    // Fase 1: piso 1 → olho → mina. Devolve 'elite' | 'comum'.
    async function piso1(plano, ocuparSempre = false) {
      const base = plano.planesId * 100;
      await entrar(plano.planesId, base + 1);
      await talvezDominar();
      log('explorando o 1º piso do plano', plano.planesId);
      const olho = await explorarAte(TRANSMISSORES.olho);
      log('olho em', olho.x, olho.y); await pisar(olho);
      for (let i = 0; i < 60 && W().layerId !== base + 3; i++) await dorme(100);
      await dorme(500);
      // a sala do olho (3×3): coleta todos os baús primeiro, depois vai à mina
      const mina = await minaDaSalaDoOlho();
      const elite = MINA_ELITE.test(nomeEv(mina));
      log('mina', nomeEv(mina));
      if (elite || ocuparSempre) { await pisarEm(mina); await dorme(600); }
      return elite ? 'elite' : 'comum';
    }

    // A camada é minha? (o servidor diz o dono de cada piso)
    async function pisoMeu(layerId) {
      const pl = (await lista()).find(p => p.planesId === Math.floor(layerId / 100)); const l = pl && (pl.planesLayerList || []).find(x => x.layerId === layerId);
      return !!l && (l.occupyUserId | 0) > 0 && (l.occupyUserId | 0) === (j.jogador.id | 0);
    }
    // Procura a torre do piso atual, luta e confirma com o servidor que o piso ficou meu.
    // Dica do jogador: a torre fica sempre junto do portal de entrada, nunca lá embaixo. Procura em volta dele, abrindo o círculo aos poucos;
    // saída e minas ficam para depois. Se a torre já apareceu mas o caminho está fechado, abre os quadrados perto dela.
    function pertoDoPortal() {
      const w = W(), chegada = { x: w.posX, y: w.posY }, dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      return (x, y, Wd, Hd) => {
        const g = grade(), torre = g.find(c => TORRES.includes(tipoEv(c))); if (torre) return dist({ x, y }, torre) * 3;
        const portal = g.filter(c => [998, 62, 72, 92].includes(tipoEv(c))).sort((a, b) => dist(a, chegada) - dist(b, chegada))[0] || chegada;
        return dist({ x, y }, portal) * 3 + (y > portal.y && y >= Hd * 0.6 ? 6 : 0);
      };
    }
    async function dominar() {
      const id = W().layerId;
      if (await pisoMeu(id)) return true;
      for (let t = 0; t < 3; t++) {
        const l1 = nLutas; lutouTorre = false; log('procurando a torre em volta do portal');
        const alvo = await explorarAte(TORRES, 400, pertoDoPortal(), { semTesouros: true, parar: () => lutouTorre });
        if (!lutouTorre && alvo) await pisarEm(alvo);
        if (cena() === 'batalha' || (nLutas === l1 && await esperarCena('batalha', 3000))) await depoisDaLuta();
        await dorme(500);
        if (await pisoMeu(id)) { log('✔ torre derrotada, piso dominado'); return true; }
        if (W().layerId !== id) await irCamada(id);
      }
      return false;
    }
    // modo "atacar as torres": tenta em cada piso; se não der, segue em frente
    async function talvezDominar() {
      if (!opt.protetor) return;
      try { if (!await dominar()) log('não venceu a torre deste piso — seguindo'); }
      catch (e) { if (e.message === 'parado' || cena() !== 'planos') throw e; log('torre: ' + e.message + ' — seguindo'); }
    }
    async function excluir(planesId) {
      await sair();
      log('excluindo plano', planesId, '(1º piso sem mina elite)');
      P.enviarPlanos(j, P.OP.DESISTIR, [planesId]); await dorme(2000);
      if ((await lista()).some(p => p.planesId === planesId)) throw new Error('não excluiu — a conta pede senha secundária? digite no jogo e rode de novo');
    }
    // Ciclo: abre plano médio → 1º piso → olho; sem elite, exclui e tenta outro.
    async function buscarElite(maxPlanos = 5, tipo = 'medio', exigirElite = true) {
      for (let n = 1; n <= maxPlanos; n++) {
        if ((opt.parado ? opt.parado() : window.__botParar)) throw new Error('parado');
        const plano = (n === 1 && opt.retomar) || await abrirPlano(tipo);
        if (exigirElite && opt.marcar) opt.marcar(plano.planesId, true);   // se cair no meio, o bot volta e confere este plano de novo
        const r = await piso1(plano, !exigirElite);
        if (r === 'elite' && opt.marcar) opt.marcar(plano.planesId, false);
        if (r === 'elite') { log('✔ mina ELITE ocupada no plano', plano.planesId); return plano; }
        if (!exigirElite) { log('✔ mina comum ocupada no plano', plano.planesId, '(elite não exigida)'); return plano; }
        if (opt.dominarAntes) {
          log('mina comum: dominando o plano antes de excluir');
          await irCamada(plano.planesId * 100 + 1);
          if (!await dominar()) throw new Error('não venceu a torre — plano mantido, nada foi excluído');
        }
        await excluir(plano.planesId); if (opt.marcar) opt.marcar(plano.planesId, false);
      }
      throw new Error('não achou elite em ' + maxPlanos + ' planos');
    }


    // ---------- Fase 2: chave dourada e pisos 2 → 5 ----------
    // Tipos: 61 transmissor normal (sobe) · 62 volta · 71 transmissor de ouro (precisa chave) · 72 volta
    //        91 transmissor secundário (piso da chave) · 92 volta · 1 chefes nomeados (dropam a chave, ~100 de energia) · 8 olho
    async function irCamada(layerId) {
      if (W().layerId === layerId) return;
      P.enviarPlanos(j, P.OP.CAMADA, [layerId]);
      for (let i = 0; i < 90 && W().layerId !== layerId; i++) await dorme(100);
      await dorme(500);
      if (W().layerId !== layerId) throw new Error('não conseguiu ir para a camada ' + layerId);
    }
    // Dicas do jogador: transmissor normal e de ouro ficam sempre na METADE DE BAIXO do piso;
    // o secundário fica perto do castelo (base), para os lados ou um pouco abaixo.
    const preferirBaixo = (x, y, Wd, Hd) => (y < Hd / 2 ? 6 : 0) - y * 0.3;
    const preferirPertoDaBase = (x, y) => { const b = grade().find(c => tipoEv(c) === 998); return b ? (Math.abs(x - b.x) + Math.abs(y - b.y)) * 0.8 : 0; };
    async function usarTransmissor(tipos, nome) {
      const antes = W().layerId;
      const pref = tipos.some(t => [61, 71].includes(t)) ? preferirBaixo : tipos.includes(91) ? preferirPertoDaBase : null;
      const t = await explorarAte(tipos, 400, pref);
      log(nome, 'em', t.x, t.y);
      await pisarEm(t);
      for (let i = 0; i < 120 && W().layerId === antes; i++) { await dorme(100); if (cena() === 'batalha') await depoisDaLuta(); }
      await dorme(600);
      if (W().layerId === antes) throw new Error(nome + ': não mudou de piso');
      log('agora na camada', W().layerId);
    }
    async function pegarChave(precisa = 1) {
      for (let tent = 0; tent < 3 * precisa && !((W().goldKeyCount | 0) >= precisa); tent++) {
        const bicho = await explorarAte([1], 400);
        log('bicho da chave:', nomeEv(bicho), 'em', bicho.x, bicho.y);
        await pisarEm(bicho); await esperarCena('planos', 300000); await dorme(400);
        log('chaves de ouro:', W().goldKeyCount);
      }
      if (!((W().goldKeyCount | 0) >= precisa)) throw new Error('não conseguiu ' + (precisa > 1 ? 'as ' + precisa + ' chaves' : 'a chave') + ' de ouro');
    }
    async function ocuparMinaDoOlho(baseOlho) {
      const o = await explorarAte([8]); log('olho em', o.x, o.y); await pisarEm(o);
      for (let i = 0; i < 60 && W().layerId !== baseOlho; i++) await dorme(100);
      await dorme(500);
      const mina = await minaDaSalaDoOlho();
      log('mina do olho:', nomeEv(mina));
      const { dist, pai } = bfs(); const viz = vizinhos(mina.x, mina.y).map(([x, y]) => x + ',' + y).filter(k => dist.has(k))[0];
      await pisarEm(mina); await dorme(600);
      return nomeEv(mina);
    }
    // Depois do 1º piso: chave(s) de ouro no transmissor secundário → sobe pela cadeia de pisos → ocupa a mina de cada olho.
    // Médio/baixo: 1 chave, olho do 5º piso. Grande: 2 chaves, olhos do 5º e do último piso. Atual: nada (só tem o olho do 1º).
    async function completar(planesId) {
      const b = planesId * 100;
      const pl = (await lista()).find(p => p.planesId === planesId) || {};
      const L = layout(nPisosDe(pl));
      if (L.olhos.length < 2) return null;
      await entrar(planesId);
      const ativo = n => (pl.planesLayerList || []).some(l => l.layerId === b + n && l.isActived);
      const pos = n => L.cadeia.indexOf(n);
      // ponto de partida: o piso mais alto da cadeia já liberado
      let atual = 1; for (const n of L.cadeia) if (ativo(n)) atual = n;
      const chavesFaltando = L.ouro.filter(n => pos(n) >= pos(atual)).length;
      if (chavesFaltando > (W().goldKeyCount | 0)) {
        await irCamada(b + 1);
        await usarTransmissor([91], 'transmissor secundário');
        await pegarChave(chavesFaltando);
      }
      let ultima = null;
      for (const o of L.olhos.slice(1)) {
        if ((opt.parado ? opt.parado() : window.__botParar)) throw new Error('parado');
        if (ativo(o.sala)) { log('olho do piso', o.de, 'já ocupado'); continue; }
        await subirAte(b, L, o.de);
        ultima = await ocuparMinaDoOlho(b + o.sala);
        log('✔ mina do olho:', ultima);
      }
      log('✔ plano completo');
      return ultima;
    }
    // sobe pelos transmissores (normal ou de ouro) até o piso alvo da cadeia
    async function subirAte(b, L, alvo) {
      for (let passo = 0; passo < 14; passo++) {
        let n = (W().layerId | 0) - b;
        if (L.cadeia.indexOf(n) < 0) {                 // fora da cadeia: volta para o piso mais alto conhecido
          const pl = (await lista()).find(p => p.planesId === b / 100) || {};
          const at = L.cadeia.filter(x => (pl.planesLayerList || []).some(l => l.layerId === b + x && l.isActived));
          n = at.length ? at[at.length - 1] : 1; await irCamada(b + n);
        }
        if (n === alvo) { await talvezDominar(); return; }
        if (L.cadeia.indexOf(n) > L.cadeia.indexOf(alvo)) { await irCamada(b + alvo); return; }
        const ouro = L.ouro.includes(n);
        if (n !== 1) await talvezDominar();
        await usarTransmissor(ouro ? [71] : [61], (ouro ? 'transmissor de ouro ' : 'transmissor normal ') + 'no piso ' + n);
      }
      throw new Error('não chegou ao piso ' + alvo);
    }

    return { completar, subirAte, layout, nPisosDe, TIPOS_PLANO, abrirPlano, irCamada, usarTransmissor, pegarChave, lista, abrirPlanoMedio, piso1, excluir, buscarElite, entrar, sair, explorarAte, bfs, W, grade, tipoEv, nomeEv, pisarEm, depoisDaLuta, log, julgamentos: () => julgamentosLutados, lutas: () => nLutas };
  };

  // ---------- Bot de Planos (atual, baixo, médio ou grande — escolhido no painel) ----------
  // Regra: 1º piso precisa de Mina Elite (senão exclui e abre outro); depois chave dourada → pisos 2..5 → olho do 5º piso.
  async function loopBotPlanos(c, ativo) {
    const j = c.jogo; const P = await importar(c, 'castelo/planos_modelo.js');
    const chaveComum = 'lrPlanosEmBusca_' + idDe(c); const emBusca = () => { try { return JSON.parse(localStorage.getItem(chaveComum) || '[]'); } catch (_) { return []; } };
    const opt = { marcar: (id, sim) => { const l = emBusca().filter(x => x !== id); if (sim) l.push(id); localStorage.setItem(chaveComum, JSON.stringify(l)); }, dominarAntes: cc(c, 'planosDominarAntes') !== false,
      protetor: !!cc(c, 'protetor'), parado: () => !!(c.ativo && !c.ativo()), log: (...a) => { status(c, 'Planos: ' + a.join(' ')); console.info('[botPlanos]', c.nome, ...a); } };
    const B = await criarBotPlanos(j, P, opt);
    const ENERGIA_MIN = 1;     // só para quando a essência zerar
    while (ativo()) {
      if ((j.planos.energyLeft | 0) < ENERGIA_MIN) { status(c, `Planos: essência baixa (${j.planos.energyLeft}) — parado`); break; }
      const lista = await B.lista();
      const ativa = (pl, n) => (pl.planesLayerList || []).some(l => l.layerId === pl.planesId * 100 + n && l.isActived);
      // plano que ficou no meio da busca pela elite: confere a mina de novo antes de decidir qualquer coisa
      const exigir = cc(c, 'planosElite') !== false; for (const id of emBusca()) if (!lista.some(x => x.planesId === id)) opt.marcar(id, false);
      opt.retomar = exigir ? lista.find(x => emBusca().includes(x.planesId)) || null : null;
      const pendente = !opt.retomar && lista.find(pl => { const L = B.layout(B.nPisosDe(pl)); return ativa(pl, 3) && L.olhos.some(o => !ativa(pl, o.sala)); });
      const tipo = cc(c, 'planosTipo') || 'medio';
      try {
        const NOME_N = { 5: 'atual', 11: 'baixo/médio', 17: 'grande' }; const NOME_T = { atual: 'atual', baixo: 'baixo', medio: 'médio', grande: 'grande' };
        if (pendente) {
          const n = B.nPisosDe(pendente); const nome = (P.tplPlano && (P.tplPlano(j, pendente.planesTempId) || {}).PlanesName) || ('plano ' + (NOME_N[n] || ''));
          status(c, `Planos: terminando o ${nome} que já estava aberto (só depois abre um ${NOME_T[tipo]})`);
          await B.completar(pendente.planesId); placar(c).v++;
        }
        else if (opt.retomar || lista.length < (j.planos.maxPlanesCount || 2)) { status(c, 'Planos: abrindo plano ' + NOME_T[tipo]); const pl = await B.buscarElite(Math.max(1, +cc(c, 'planosMax') || 6), tipo, exigir); await B.completar(pl.planesId); placar(c).v++; }
        else { status(c, 'Planos: todas as vagas de plano já estão completas'); break; }
      } catch (e) { status(c, 'Planos: ' + e.message); break; }
      await B.sair();
    }
    try { await B.sair(); } catch (_) {}
  }

  // ---------- Campo de Batalha (Vanguarda) ----------
  const ehCampo = id => id === 4701 || (id >= 4000 && id < 4500 && ![4301, 4302, 4303].includes(id));   // 4701 = Pico de Gelo e Fogo
  // reconhece também pelo que o mapa tem (placar de abates + exércitos), caso o número mude
  const temCaraDeCampo = ev => !!(ev && ev.exercitos && ev.info && 'hitCount' in ev.info && 'relatorio' in ev && ev._clicouExercito);
  const estaNoCampo = cn => !!(cn && cn.raiz && cn.raiz.name === 'campanha' && (ehCampo(cn.mapaId | 0) || temCaraDeCampo(cn.evento)));
  // a luta veio do campo de batalha? (o mapa fica guardado em cenaCeu durante a luta)
  function lutaDeCampo(j) { try { return estaNoCampo(j.cenaCeu); } catch (_) { return false; } }
  const campoMorto = a => a && (a.estado === 1 || a.estado === 3);
  // id do campo aberto agora para o nível da conta (só confia no que o servidor avisou)
  async function campoAbertoId(j, vez = 0) {
    const cm = j.chefeMundial; if (!cm || !cm.estadosPvp) return 0; const nv = j.jogador.nivel | 0;
    const abertos = [...cm.estadosPvp].filter(([id, e]) => e === 0 && ehCampo(+id)).map(([id]) => +id); if (!abertos.length && !cm.pvpWarIsOpen) return 0;
    const tpls = await cm.templatesPvp().catch(() => []);
    const serve = id => { const t = tpls.find(x => +x.CampaignId === id); return !t || (nv >= (+t.MinLevel || 0) && (!+t.MaxLevel || nv <= +t.MaxLevel)); };
    // o botão Entrar do jogo pede sempre o 4701; os outros abertos só entram na fila se ele não deixar
    const bons = [4701, ...abertos.filter(id => id !== 4701).sort((a, b) => a - b)].filter(serve); return bons.length ? bons[vez % bons.length] : 0;
  }
  const campoPode = c => { try { return (!!c.jogo.chefeMundial.campoAberto() || c.jogo.chefeMundial.estadosPvp.get(4701) === 0 || !!c.jogo.chefeMundial.pvpWarIsOpen) && (cfg.campoZerado || (c.jogo.jogador.warFieldCount | 0) > 0 || estaNoCampo(c.jogo.cena)); } catch (_) { return false; } };
  // inimigos livres: do outro time, online, vivos e fora de luta (as suas outras contas ficam de fora, se a opção estiver ligada)
  function campoAlvos(ev, eu, evitar) {
    const l = []; if (!ev.exercitos) return l;
    for (const a of ev.exercitos.porUser.values()) {
      if (!a || a === eu || a.destroyed || a.ehAmigo || a.lutando || campoMorto(a) || !a.ficha || !a.ficha.online) continue;
      const id = a.ficha.playerId; if (poupar(id) || (evitar.get(id) || 0) > Date.now()) continue;
      l.push({ a, id, d: Math.hypot(a.lx - eu.lx, a.ly - eu.ly) });
    }
    return l.sort((x, y) => x.d - y.d);
  }
  const campoDono = new Map();   // conta → a execução do bot do campo que vale agora
  const campoLigado = id => { const f = campoDono.get(id); return !!f && !!f(); };
  async function loopCampo(c, ativo) {
    campoDono.set(c.id, ativo);
    try { await cacarNoCampo(c, ativo); }
    finally {
      if (campoDono.get(c.id) === ativo) {
        campoDono.delete(c.id);
        const j0 = c.jogo; esperaCena(j0, ['castelo', 'ceu'], 240000).then(() => { if (!campoDono.has(c.id)) memoriaLeve(c, j0, false); }).catch(() => {});   // saiu do campo: volta aos desenhos normais
        try { const cn = c.jogo.cena; if (cena(c.jogo) === 'batalha' && lutaDeCampo(c.jogo) && cn.auto) cn.definirAuto(false); } catch (_) {}   // parou no meio da luta: devolve o controle
      }
    }
  }
  // Sem entradas no dia o jogo deixa entrar do mesmo jeito (dá fama, só não dá os prêmios do dia), mas pergunta antes.
  // Aqui o bot responde "sim" apenas a essa pergunta; qualquer outro aviso continua aparecendo para a pessoa.
  async function entrarNoCampo(j, id) {
    const zerado = (j.jogador.warFieldCount | 0) <= 0, antes = Object.prototype.hasOwnProperty.call(j, 'alerta') ? j.alerta : null, original = j.alerta;
    let minha = null;
    if (zerado && typeof original === 'function') {
      const pergunta = j.fabrica.texto('pvpselectFrame.enterwarTip');
      minha = j.alerta = function (titulo, texto, resposta) { if (pergunta && texto === pergunta && typeof resposta === 'function') { resposta(true); return null; } return original.apply(j, arguments); };
    }
    try { j.abrirJanela('warfield', id); await esperaCena(j, ['campanha', 'batalha'], 12000); }
    finally { if (minha && j.alerta === minha) { if (antes) j.alerta = antes; else delete j.alerta; } }
  }
  async function cacarNoCampo(c, ativo) {
    let j = c.jogo, entrou = false, tentativas = 0, ultEntrada = 0, alvo = null, desde = 0, ultAndar = 0, lutas = 0, emLuta = false, estranho = 0, fora = 0; const evitar = new Map();
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
        memoriaLeve(c, j, true);   // 3 contas ou mais no campo passavam de 7 GB no processo de vídeo: ele caía e todas recarregavam juntas
        const cn = j.cena;
        if (cena(j) === 'batalha') {
          fora = 0; if (!emLuta) { emLuta = true; if (lutaDeCampo(j)) { lutas++; placar(c).v = lutas; } }
          alvo = null; status(c, `Campo de batalha: lutando (${lutas} luta${lutas === 1 ? '' : 's'})`); await dorme(1500); continue;
        }
        emLuta = false;
        if (estaNoCampo(cn)) {
          entrou = true; estranho = 0; fora = 0; tentativas = 0; const ev = cn.evento, eu = cn.proprio;
          if (ev && ev.relatorio) { status(c, `Campo de batalha encerrado · ${lutas} lutas`); await dorme(12000); if (estaNoCampo(j.cena)) await irCastelo(j); break; }
          if (!ev || !ev.exercitos || !eu) { status(c, 'Campo de batalha: carregando o mapa'); await dorme(1000); continue; }
          const pts = ev.info ? ` · ${ev.info.score | 0} pontos · ${ev.info.hitCount | 0} abates` : '';
          if (campoMorto(eu)) {
            alvo = null; const falta = Math.max(0, Math.round(((eu.riverTime | 0) - (eu.riverInicio ? Date.now() - eu.riverInicio : 0)) / 1000));
            status(c, `Campo de batalha: esperando renascer${falta ? ' (' + falta + 's)' : ''}${pts}`); await dorme(1000); continue;
          }
          if (eu.lutando) { await dorme(700); continue; }
          if (alvo) {
            const a = alvo.a, vale = !a.destroyed && !a.lutando && !campoMorto(a) && a.ficha.online && !poupar(alvo.id);
            if (vale && ev.alvo === a && Date.now() - desde < 20000) { await dorme(400); continue; }          // ainda perseguindo
            if (vale && ev.alvo !== a && Date.now() - desde < 3500) { await dorme(400); continue; }            // ataque enviado: espera a luta abrir
            if (vale) evitar.set(alvo.id, Date.now() + 15000);                                              // não deu: tenta outro por um tempo
            if (ev.alvo === a && ev._destravar) ev._destravar(); alvo = null;
          }
          const livres = campoAlvos(ev, eu, evitar);
          if (livres.length) {
            const perto = livres.slice(0, 3); const x = perto[Math.floor(Math.random() * perto.length)];
            if (ev._clicouExercito(x.a)) { alvo = x; desde = Date.now(); status(c, `Campo de batalha: indo atacar ${x.a.ficha.nickName || 'inimigo'}${pts}`); }
            else evitar.set(x.id, Date.now() + 5000);
            await dorme(400); continue;
          }
          status(c, 'Campo de batalha: procurando inimigo livre' + pts);
          if (Date.now() - ultAndar > 6000 || (eu.parado && Date.now() - ultAndar > 1500)) {                      // ninguém livre à vista: anda pelo mapa
            ultAndar = Date.now(); for (let i = 0; i < 8; i++) if (cn.perseguirAte(Math.random() * cn.mapa.largura, Math.random() * cn.mapa.altura) === 'anda') break;
          }
          await dorme(700); continue;
        }
        // dentro de um mapa que não reconheço: nunca expulsa a conta de um possível campo de batalha
        if (cena(j) === 'campanha' && (tentativas > 0 || ((cn.mapaId | 0) >= 4000 && (cn.mapaId | 0) < 5000))) {
          if (!estranho) estranho = Date.now();
          if (Date.now() - estranho < 15000) { status(c, 'Campo de batalha: carregando o mapa ' + (cn.mapaId | 0)); await dorme(1000); continue; }
          status(c, `Campo de batalha: não conheço o mapa ${cn.mapaId | 0} — deixei a conta aí dentro`); break;
        }
        estranho = 0;
        // fora do campo
        if (!fora) fora = Date.now();
        if (entrou && Date.now() - fora < 3000) { await dorme(500); continue; }   // a tela só está trocando entre o mapa e a luta: não pede para entrar de novo
        try { j.chefeMundial.pedirEstados && j.chefeMundial.pedirEstados(); } catch (_) {}
        const id = await campoAbertoId(j, tentativas);
        if (!id) { if (entrou) { status(c, `Campo de batalha encerrado · ${lutas} lutas`); break; } status(c, 'Campo de batalha: esperando abrir'); await dorme(5000); continue; }
        if (!cfg.campoZerado && (j.jogador.warFieldCount | 0) <= 0) { status(c, 'Campo de batalha: sem entradas hoje'); break; }
        if (Date.now() - ultEntrada < 10000) { await dorme(1000); continue; }
        if (tentativas >= 5) { status(c, 'Campo de batalha: não consegui entrar — tente pelo ícone do jogo'); break; }
        if (cena(j) !== 'castelo') { await irCastelo(j); await dorme(1000); }
        tentativas++; ultEntrada = Date.now(); status(c, `Entrando no campo de batalha (mapa ${id})${(j.jogador.warFieldCount | 0) > 0 ? '' : ' · entradas zeradas, só pela fama'}`);
        await entrarNoCampo(j, id);
      } catch (e) { status(c, 'Campo de batalha: ' + e.message); await dorme(3000); }
    }
    if (!ativo()) { try { const ev = j.cena && j.cena.evento; if (estaNoCampo(j.cena) && ev && ev._destravar) ev._destravar(); } catch (_) {} status(c, 'Parado'); }
  }

  // ---------- Mina de Ametista (Vanguarda) ----------
  const ehMina = cn => !!(cn && cn.raiz && cn.raiz.name === 'campanha' && [30000, 30001].includes(cn.mapaId | 0));
  const MINA_VAGAO = [3000003, 3000102], MINA_ENTREGA = [3000004, 3000103];
  const minaAberta = j => { try { return !!j.eventos1.mineralAberto; } catch (_) { return false; } };
  const minaPode = c => (c.jogo.jogador.nivel | 0) >= 25 && !feitoHoje(c, 'mina') && (minaAberta(c.jogo) || ehMina(c.jogo.cena));
  const minaTipos = new Map();   // aprende quais pontos do mapa são minério: "tipo|sub|nome" → { ok, falha }
  const minaChave = n => [n.tipo, n.sonType, n.nome].join('|');
  const idNo = n => n.campDataId || n.id;
  // tipos de ponto em que já houve coleta de verdade (do bot ou do jogador): fica guardado
  const minaCertos = new Set((() => { try { return JSON.parse(localStorage.getItem('lr_minaTipos') || '[]'); } catch (_) { return []; } })());
  const MINA_NPC = [3000002, 3000056, 3000101];
  // visto no jogo: ametista = tipo 61, subtipo 2351 (Ametista Bruta, Veio de Ametista, Ametista Rara); estado 8 = renascendo
  const ehMinerio = n => ((n.tipo | 0) === 61 && +n.sonType === 2351) || (n.tipo | 0) === 91 || minaCertos.has(minaChave(n));
  const anotarMina = (c, t) => { registro.push(new Date().toLocaleTimeString('pt-BR') + '  ' + (c.nome || c.id) + ': [mina] ' + t); };
  const minaVistos = new Map();
  // vê a coleta em andamento e aprende qual ponto é minério (vale também quando a pessoa coleta à mão)
  function minaAprender(c, cn) {
    const ev = cn.evento; if (!ev || !ev._coleta) return;
    const n = (cn.nos || []).find(x => x.id === ev._coletaNo); if (!n || minaVistos.get(c.id) === n) return;
    minaVistos.set(c.id, n); const k = minaChave(n); anotarMina(c, 'coletando em ' + JSON.stringify([k, n.id, n.campDataId, n.resource, n.state, n.x, n.y]));
    if (!minaCertos.has(k)) { minaCertos.add(k); try { localStorage.setItem('lr_minaTipos', JSON.stringify([...minaCertos])); } catch (_) {} }
  }
  // registra no log os pontos do mapa, agrupados por tipo
  function minaResumo(c, cn) {
    const g = new Map(); for (const n of cn.nos || []) { const k = [n.tipo, n.sonType, n.resource, n.state, n.nome].join('|'); const x = g.get(k) || { q: 0, n }; x.q++; g.set(k, x); }
    const eu = cn.proprio || {}; anotarMina(c, 'mapa ' + cn.mapaId + ' pontos ' + (cn.nos || []).length + ' eu ' + eu.lx + ',' + eu.ly + ' (tipo|sub|recurso|estado|nome)');
    for (const [k, x] of [...g].slice(0, 40)) anotarMina(c, x.q + 'x ' + k + ' ex. ' + [x.n.id, x.n.campDataId, x.n.x, x.n.y, x.n.handlerRangeServidor].join(','));
  }
  setInterval(async () => { try { for (const c of await contas()) if (ehMina(c.jogo.cena)) minaAprender(c, c.jogo.cena); } catch (_) {} }, 1000);
  function minaPontos(cn, evitar) {
    const eu = cn.proprio, l = [], temMinerio = (cn.nos || []).some(ehMinerio);
    for (const n of cn.nos || []) {
      if (![1, 19, 20].includes(n.state) || (temMinerio && !ehMinerio(n)) || MINA_NPC.includes(idNo(n)) || MINA_VAGAO.includes(idNo(n)) || MINA_ENTREGA.includes(idNo(n))) continue;
      if (n.tipo === 171 || +n.sonType === 2336 || [41, 42, 62, 63].includes(n.tipo | 0)) continue;     // portais e monstros
      if ((evitar.get(n.id) || 0) > Date.now()) continue;
      const k = minaTipos.get(minaChave(n)) || { ok: 0, falha: 0 }; if (!ehMinerio(n) && !k.ok && k.falha >= 3) continue;
      const nome = String(n.nome || ''), vale = /rar[ao]|avan[cç]/i.test(nome) ? 60 : /veio|m[eé]di/i.test(nome) ? 40 : 30;
      const parece = k.ok ? 3 : /min[aeé]|ametista/i.test(nome) ? 2 : 1;
      l.push({ n, parece, nota: vale / (Math.hypot(n.x - eu.lx, n.y - eu.ly) + 400) });
    }
    return l.sort((a, b) => b.parece - a.parece || b.nota - a.nota).map(x => x.n);
  }
  async function loopMina(c, ativo) {
    let j = c.jogo, entrou = false, tentativas = 0, ultEntrada = 0, alvo = null, desde = 0, mexeu = 0, coletou = false, ultAndar = 0, falhasNpc = 0, evAnt = null, resumoEm = 0, teste = 0, rendeu = 0, qtd = '', voltas = 0, ganhos = 0, minUlt = 0; const evitar = new Map();
    // responde "sim" só à conversa do NPC que o bot foi visitar
    const falarCom = async (cn, ev, ids, mudou) => {
      const no = (cn.nos || []).find(n => ids.includes(idNo(n)) && n.state !== 0 && n.state !== 8 && n.state !== 9); if (!no) return null;
      let respondeu = false, pedidos = 0; const comecou = Date.now();
      const responder = (t, sim) => j.socket.enviar(5033, new (j.Escritor)().int(1, t.mapId).int(2, t.nodeId).bool(7, sim).fim());
      ev._dialogo = function (t, i) {
        const id = t.nodeId | 0;
        if (!ativo()) { delete ev._dialogo; return ev._dialogo(t, i); }
        // conversa atrasada do outro NPC da mina: recusa e continua no comando; o resto é do jogador
        if (!ids.includes(id)) {
          if (MINA_VAGAO.includes(id) || MINA_ENTREGA.includes(id)) { anotarMina(c, 'conversa fora de hora do NPC ' + id + ', recusada'); responder(t, false); return true; }
          return Object.getPrototypeOf(ev)._dialogo.call(ev, t, i);
        }
        anotarMina(c, 'NPC ' + id + ' respondeu após ' + ((Date.now() - comecou) / 1000).toFixed(1) + ' s'); respondeu = true; responder(t, true); return true;
      };
      try {
        cn.visitarNo(no); ultAndar = Date.now(); let t0 = Date.now(), t1 = 0; const ini = t0;
        while (ativo() && j.cena === cn && Date.now() - t0 < 45000 && Date.now() - ini < 300000) {
          if (mudou()) return true;
          if (!respondeu && cn.proprio && !cn.proprio.parado) t0 = Math.max(t0, Date.now() - 6000);   // andando: o prazo não corre
          if (respondeu && !t1) t1 = Date.now(); if (t1 && Date.now() - t1 > 6000) break;
          const eu = cn.proprio;
          if (!respondeu && eu && eu.parado && Date.now() - ultAndar > 3000) {   // parado sem conversa: ao lado do NPC pede de novo; longe, volta a andar
            ultAndar = Date.now(); pedidos++; const perto = Math.hypot(no.x - eu.lx, no.y - eu.ly) < 90;
            anotarMina(c, 'sem conversa do NPC ' + idNo(no) + (perto ? ' ao lado dele' : ' longe dele') + ', tento de novo (' + pedidos + ')');
            if (perto && pedidos % 2 && cn._enviarChegada) cn._enviarChegada(no); else cn.visitarNo(no);
          }
          await dorme(300);
        }
        return mudou();
      } finally { delete ev._dialogo; }
    };
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
        const cn = j.cena;
        if (cena(j) === 'batalha') { alvo = null; status(c, 'Mina: em combate'); await dorme(1500); continue; }
        if (!ehMina(cn)) {
          if ((j.jogador.nivel | 0) < 25) { status(c, 'Mina de Ametista: precisa de nível 25'); break; }
          if (feitoHoje(c, 'mina')) { status(c, 'Mina de Ametista: entregas de hoje já feitas ✔'); break; }
          if (!minaAberta(j)) {   // o aviso de abertura do jogo pode faltar com a mina aberta: tenta entrar a cada 30 s
            // saiu do mapa sem o aviso: pode ter sido luta, queda ou troca de cena; tenta voltar 3 vezes antes de concluir que fechou
            if (entrou && voltas >= 3) { status(c, 'Mina de Ametista fechou'); break; }
            status(c, entrou ? 'Mina de Ametista: saí da mina, tentando voltar' : 'Mina de Ametista: esperando abrir (tento entrar a cada 30 s)');
            if (Date.now() - teste >= (entrou ? 8000 : 30000)) {
              if (entrou) { voltas++; anotarMina(c, 'fora da mina, cena ' + cena(j) + ', volta ' + voltas); }
              teste = Date.now(); if (cena(j) !== 'castelo') { await irCastelo(j); await dorme(1000); }
              if (!ativo()) break; j.socket.enviar(8633); await esperaCena(j, 'campanha', 6000);
            } else await dorme(3000);
            continue;
          }
          if (Date.now() - ultEntrada < 10000) { await dorme(1000); continue; }
          if (tentativas >= 5) { status(c, 'Mina de Ametista: não consegui entrar'); break; }
          if (cena(j) !== 'castelo') { await irCastelo(j); await dorme(1000); }
          tentativas++; ultEntrada = Date.now(); status(c, 'Entrando na Mina de Ametista'); j.socket.enviar(8633);
          await esperaCena(j, 'campanha', 9000); continue;
        }
        entrou = true; tentativas = voltas = 0; const ev = cn.evento, eu = cn.proprio, carro = ev && ev.meuCarro;
        if (ev !== evAnt) { evAnt = ev; alvo = null; }
        if (!eu || !carro || !ev.maxCount || !cn.carregado) { status(c, 'Mina: carregando'); await dorme(1000); continue; }
        if (campoMorto(eu)) { alvo = null; status(c, 'Mina: esperando renascer'); await dorme(1000); continue; }
        const max = ev.maxCount | 0; placar(c).v = carro.hand_count | 0;
        const resumo = ` · ${carro.minerals | 0}/200 minérios · entregas ${carro.hand_count | 0}/${max}`;
        if (carro.hand_count >= max || (carro.is_own !== 1 && carro.get_count >= max)) {
          marcarHoje(c, 'mina'); status(c, `Mina de Ametista: entregas de hoje feitas ✔ (${carro.hand_count}/${max})`); await irCastelo(j); break;
        }
        if (falhasNpc >= 4) { status(c, 'Mina: não consegui falar com o NPC — veja no jogo o que apareceu'); break; }
        if (carro.is_own !== 1) {
          status(c, 'Mina: buscando o vagão' + resumo);
          const r = await falarCom(cn, ev, MINA_VAGAO, () => !!ev.meuCarro && ev.meuCarro.is_own === 1); if (r) falhasNpc = 0; else { falhasNpc++; await dorme(1500); } continue;
        }
        if (carro.minerals < 200 && carro.pick_count >= 100) { status(c, 'Mina: o jogo não deixa coletar mais neste vagão (100 coletas) e faltou chegar a 200 — entregue à mão se quiser' + resumo); await dorme(3000); continue; }
        if (carro.minerals >= 200) {   // só entrega com o vagão cheio
          if (ev._cancelarColeta) ev._cancelarColeta(); alvo = null; const h = carro.hand_count;
          status(c, 'Mina: levando o vagão para entregar' + resumo);
          const r = await falarCom(cn, ev, MINA_ENTREGA, () => !ev.meuCarro || ev.meuCarro.hand_count > h || ev.meuCarro.is_own !== 1); if (r) falhasNpc = 0; else { falhasNpc++; await dorme(1500); } continue;
        }
        // coleta
        minaAprender(c, cn);
        if (Date.now() - resumoEm > (resumoEm ? 60000 : 0)) { resumoEm = Date.now(); minaResumo(c, cn); }
        if (alvo) {
          const k = minaTipos.get(minaChave(alvo)) || { ok: 0, falha: 0 }; minaTipos.set(minaChave(alvo), k);
          // cada ametista rende duas vezes; depois o jogo pode deixá-la no mapa sem render: coleta 2x e parte para a próxima
          if (carro.minerals > minUlt) { ganhos++; minUlt = carro.minerals; }
          if (ganhos >= 2) {
            anotarMina(c, 'coletou 2x em ' + (alvo.nome || '') + ' ' + alvo.id + ', vai para a próxima'); evitar.set(alvo.id, Date.now() + 120000);
            if (ev._cancelarColeta) ev._cancelarColeta(); alvo = null; qtd = ''; continue;
          }
          // o jogo repete a barra mesmo quando o ponto já não rende: sem ganho por 7 s, larga e vai para outro
          const q = carro.minerals + '|' + carro.pick_count; if (!ev._coleta || !coletou || q !== qtd) { if (coletou && qtd && q !== qtd) anotarMina(c, 'rendeu ' + qtd + ' → ' + q + ' em ' + (alvo.nome || alvo.id)); rendeu = Date.now(); qtd = q; }
          if (ev._coleta && coletou && Date.now() - rendeu > 7000) {
            anotarMina(c, 'parou de render: ' + (alvo.nome || '') + ' ' + alvo.id + ' estado ' + alvo.state); evitar.set(alvo.id, Date.now() + 120000);
            if (ev._cancelarColeta) ev._cancelarColeta(); alvo = null; qtd = ''; continue;
          }
          if (ev._coleta) { if (!coletou) { coletou = true; k.ok++; } mexeu = Date.now(); status(c, 'Mina: coletando' + resumo); await dorme(500); continue; }
          if (!eu.parado && !coletou) mexeu = Date.now();
          const sumiu = !(cn.nos || []).includes(alvo) || alvo.state !== 1;
          if (!sumiu && Date.now() - mexeu < (coletou ? 1500 : 5000) && Date.now() - desde < 150000) { await dorme(300); continue; }
          if (!coletou && !sumiu) { k.falha++; anotarMina(c, 'sem coleta em ' + JSON.stringify([minaChave(alvo), alvo.id, alvo.x, alvo.y]) + ' eu ' + eu.lx + ',' + eu.ly); evitar.set(alvo.id, Date.now() + (ehMinerio(alvo) ? 20000 : 60000)); }
          alvo = null;
        }
        for (const n of cn.nos || []) if (n.state === 8) evitar.delete(n.id);   // sumiu e vai renascer: volta a valer
        const pts = minaPontos(cn, evitar);
        if (pts.length) { alvo = pts[0]; coletou = false; ganhos = 0; minUlt = carro.minerals; desde = mexeu = Date.now(); status(c, `Mina: indo até ${alvo.nome || 'o minério'}${resumo}`); cn.visitarNo(alvo); await dorme(500); continue; }
        // minério todo em uso ou renascendo: espera ao lado do mais perto em vez de andar sem rumo
        const perto = (cn.nos || []).filter(n => ehMinerio(n) && !((evitar.get(n.id) || 0) > Date.now())).map(n => ({ n, d: Math.hypot(n.x - eu.lx, n.y - eu.ly) })).sort((a, b) => a.d - b.d)[0];
        if (perto) {
          status(c, 'Mina: esperando o minério renascer' + resumo);
          if (perto.d > 200 && eu.parado && Date.now() - ultAndar > 3000) { ultAndar = Date.now(); cn.perseguirAte(perto.n.x, perto.n.y); }
          await dorme(700); continue;
        }
        if ((cn.nos || []).some(ehMinerio)) { status(c, 'Mina: esperando o minério renascer' + resumo); await dorme(1000); continue; }   // todas já usadas: espera parado
        status(c, 'Mina: procurando minério' + resumo);
        if (Date.now() - ultAndar > 6000) { ultAndar = Date.now(); for (let i = 0; i < 8; i++) if (cn.perseguirAte(Math.random() * cn.mapa.largura, Math.random() * cn.mapa.altura) === 'anda') break; }
        await dorme(1000);
      } catch (e) { status(c, 'Mina: ' + e.message); await dorme(3000); }
    }
    if (!ativo()) status(c, 'Parado');
  }

  // ---------- Fazenda (Vanguarda) ----------
  async function loopFazenda(c, ativo) {
    if (!ativo()) return;
    if (!c.jogo.fazenda) { status(c, 'Fazenda ainda não liberada nesta conta'); return; }
    if (cena(c.jogo) === 'batalha') { status(c, 'Fazenda: esperando a luta acabar'); await esperaCena(c.jogo, 'castelo', 300000); }
    status(c, 'Cuidando da fazenda'); const fim = await etapaFazenda(c);
    placar(c).v++; status(c, fim || 'Fazenda: pronto');
  }

  // ---------- Boss da guilda (Terra dos Sonhos) e Altar da guilda (Vanguarda) ----------
  // Boss: guilda.emeDreamInfo.state 1 = contagem, 2 = em luta · entrar = 8847 {5:2} · mapa 7701.
  // Altar: demonio.state 1 = aberto · demonio.entrar() · mapa 7601.
  const MAPA_BOSS_GUILDA = 7701, MAPA_ALTAR = 7601;
  const noMapaDe = (j, id) => { const cn = j && j.cena; return !!(cn && cn.raiz && cn.raiz.name === 'campanha' && (cn.mapaId | 0) === id); };
  const nivelGuilda = j => ((j.guilda && j.guilda.info && j.guilda.info.levels) | 0);
  const agoraJogo = j => +((j.jogador && j.jogador.horaServidor) || Date.now());
  // o jogo só escuta estes avisos depois que a janela da guilda é aberta; aqui escutamos desde o login
  const guildaLigada = new WeakSet();
  function ligarAvisosGuilda(j) {
    if (!j || !j.guilda || !j.socket || !j.socket.ao || guildaLigada.has(j)) return;
    guildaLigada.add(j); const g = j.guilda, info = () => g.emeDreamInfo || (g.emeDreamInfo = {});
    const ouve = (op, f) => j.socket.ao(op, e => { try { f(e.msg); } catch (err) { console.warn('guilda', op, err && err.message); } });
    ouve(4728, m => { if (g._lerChefao) g._lerChefao(m); });
    ouve(4863, m => { g.__bossGanhos = m.int(1); });
    ouve(4729, m => { info().taskProcessArr = [m.int(1), m.int(2), m.int(3)]; });
    ouve(4861, m => { info().nightmareState = m.int(1); });
  }
  function bossGuildaAberto(j) {
    const e = (j.guilda && j.guilda.emeDreamInfo) || {}; if (![1, 2].includes(e.state | 0)) return false;
    const fim = Date.parse(String(e.endTime || '').replace(' ', 'T')); return !(fim > 0) || agoraJogo(j) < fim;
  }
  function bossGuildaPode(c) {
    try {
      const j = c.jogo; if (!temGuilda(j) || nivelGuilda(j) < 5 || !bossGuildaAberto(j)) return false; if (noMapaDe(j, MAPA_BOSS_GUILDA)) return true;
      const ganhos = Math.max(j.guilda.__bossGanhos | 0, (j.guilda.atividades && j.guilda.atividades.consortiaBossCount) | 0);
      return ganhos < 1 && !feitoHoje(c, 'bossGuilda') && !(j.mopup && j.mopup.isMopup);
    } catch (_) { return false; }
  }
  const altarAberto = j => { const d = j.demonio; return !!d && (d.state | 0) === 1 && (!d.openDate || d.downTime > 0); };
  function altarPode(c) {
    try {
      const j = c.jogo, d = j.demonio; if (!temGuilda(j) || !altarAberto(j)) return false; if (noMapaDe(j, MAPA_ALTAR)) return true;
      return !feitoHoje(c, 'altarGuilda') && ![1, 2, 101, 102, 104].includes(d.isCanJoin | 0);
    } catch (_) { return false; }
  }
  const ehMonstro = n => n.tipo === 41 || n.tipo === 42;
  const ehBossGuilda = n => ehMonstro(n) && (n.param1 | 0) === 3;
  const ehFruto = n => [61, 91, 1001, 1002].includes(n.tipo | 0);
  // o que fazer agora no mapa do boss: frutos (tiram o pesadelo) → monstros (tiram as imunidades) → boss
  function planoBossGuilda(j, nos, visto) {
    const e = (j.guilda && j.guilda.emeDreamInfo) || {}, p = e.taskProcessArr || [], mx = e.taskMaxProcessArr || [];
    const falta = i => mx[i] > 0 && (p[i] | 0) < mx[i];
    const frutos = nos.filter(ehFruto), monstros = nos.filter(n => ehMonstro(n) && !ehBossGuilda(n)), boss = nos.filter(ehBossGuilda);
    const fim = Date.parse(String(e.endTime || '').replace(' ', 'T')), acabando = fim > 0 && fim - agoraJogo(j) < 8 * 60e3;
    const lutando = (e.state | 0) === 2;
    if (falta(0) && frutos.length) return { alvos: frutos, txt: `colhendo Frutos do Sonho (${p[0] | 0}/${mx[0]})` };
    if (lutando && boss.length && acabando) return { alvos: boss, txt: 'atacando o boss' };
    if ((falta(1) || falta(2)) && monstros.length) return { alvos: monstros, txt: `enfraquecendo o boss (${(p[1] | 0) + (p[2] | 0)}/${(mx[1] | 0) + (mx[2] | 0)})` };
    // missão pela metade, mas nada livre no mapa: espera até 60 s aparecer antes de ir ao boss
    if ((falta(0) || falta(1) || falta(2)) && Date.now() - visto < 60e3) return { alvos: [], txt: 'esperando aparecer alvo das missões' };
    if (lutando && boss.length) return { alvos: boss, txt: 'atacando o boss' };
    return { alvos: monstros, txt: monstros.length ? 'atacando monstros' : lutando ? 'procurando o boss' : 'esperando a luta começar' };
  }
  const EVENTO_BOSS = {
    nome: 'Boss da guilda', mapa: MAPA_BOSS_GUILDA, marca: 'bossGuilda', aberto: bossGuildaAberto, plano: planoBossGuilda,
    entrar: j => j.socket.enviar(8847, new (j.Escritor)().int(5, 2).fim()),
  };
  const EVENTO_ALTAR = {
    nome: 'Altar Divino', mapa: MAPA_ALTAR, marca: 'altarGuilda', aberto: altarAberto, entrar: j => j.demonio.entrar(),
    plano: (j, nos) => { const l = nos.filter(ehMonstro), d = j.demonio || {}; return { alvos: l, txt: (l.length ? 'atacando' : 'esperando') + ` os monstros · onda ${d.waveNum | 0} · altar ${d.durability | 0}/100` }; },
  };
  // Eremitério da guilda (a Yggdrasil foi invocada): secretState 1 = contagem · 2 = coleta de almas · 3 = tempo ganhando EXP · 0 = fechado
  // Só vai lá coletar (árvore e almas) e sai: não fica no tempo de EXP. Depois vem o boss da guilda.
  const MAPA_EREMITERIO = 7501, NO_ARVORE_GUILDA = 750102;
  const faseEremiterio = j => { const e = j.eremiterio; if (!e || ![1, 2].includes(e.secretState | 0)) return 0;
    return !noMapaDe(j, MAPA_EREMITERIO) && Date.now() - (e._countDownEm || Date.now()) > 2 * 3600e3 ? 0 : e.secretState | 0; };   // aviso velho não vale
  function eremiterioPode(c) {
    try {
      const j = c.jogo; if (!temGuilda(j) || !faseEremiterio(j)) return false; if (noMapaDe(j, MAPA_EREMITERIO)) return true;
      return !feitoHoje(c, 'eremiterio') && !(j.mopup && j.mopup.isMopup);
    } catch (_) { return false; }
  }
  const ehAlma = n => !ehMonstro(n) && ![62, 63, 171].includes(n.tipo) && n.resource !== 2 && (n.campDataId || n.id) !== NO_ARVORE_GUILDA;
  const EVENTO_EREMITERIO = {
    nome: 'Eremitério', mapa: MAPA_EREMITERIO, marca: 'eremiterio', aberto: j => faseEremiterio(j) > 0, entrar: j => j.eremiterio.entrar(), aprende: true,
    plano: (j, nos, visto, c) => {
      const fase = faseEremiterio(j), almas = nos.filter(ehAlma), eu = j.eremiterio.mySelfSortInfo, pts = eu ? ` · ${eu.secretScore | 0} pontos` : '';
      const arv = nos.find(n => (n.campDataId || n.id) === NO_ARVORE_GUILDA), p = j.cena.proprio, a = c.__arvore = c.__arvore && c.__arvore.dia === diaJogo() ? c.__arvore : { dia: diaJogo(), ini: 0, perto: 0 };
      if (arv && !a.feita) {   // passa na árvore uma vez
        a.ini = a.ini || Date.now(); if (Math.hypot(arv.x - p.x, arv.y - p.y) < 120) a.perto = a.perto || Date.now();
        if ((a.perto && Date.now() - a.perto > 4000) || Date.now() - a.ini > 40e3) a.feita = true; else return { alvos: [arv], txt: 'indo na árvore' + pts };
      }
      if (fase === 1) return { alvos: [], parado: true, txt: 'esperando a coleta começar' + pts };
      if (almas.length) return { alvos: almas, txt: 'coletando almas' + pts };
      return { alvos: [], fim: Date.now() - visto > (bossGuildaPode(c) ? 20e3 : 60e3), txt: 'procurando almas' + pts };   // acabou o que coletar: sai
    },
  };
  // aprende o que não dá para coletar (NPC, enfeite): duas falhas sem nenhum acerto e para de tentar aquele tipo
  const nosAprendidos = new Map(), chaveNo = n => [n.tipo, n.sonType, n.nome].join('|');
  const anotaNo = (n, ok) => { const k = nosAprendidos.get(chaveNo(n)) || { ok: 0, falha: 0 }; k[ok ? 'ok' : 'falha']++; nosAprendidos.set(chaveNo(n), k); };
  const noInutil = n => { const k = nosAprendidos.get(chaveNo(n)); return !!k && !k.ok && k.falha >= 2; };
  async function loopEventoGuilda(c, ativo, E) {
    let j = c.jogo, entrou = false, tentativas = 0, ultEntrada = 0, alvo = null, desde = 0, visita = 0, lutas = 0, emLuta = false, visto = Date.now(), ultAndar = 0, coletou = false; const evitar = new Map();
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null); if (!novo) { status(c, E.nome + ': esperando o jogo carregar'); await dorme(2000); continue; }
        if (novo !== j) { j = c.jogo = novo; alvo = null; } ligarAvisosGuilda(j);
        if (cena(j) === 'batalha') {
          if (!emLuta) { emLuta = true; if (entrou) { lutas++; placar(c).v = lutas; } }
          alvo = null; visto = Date.now(); status(c, `${E.nome}: lutando (${lutas} luta${lutas === 1 ? '' : 's'})`); await dorme(1500); continue;
        }
        emLuta = false;
        if (noMapaDe(j, E.mapa)) {
          const cn = j.cena, eu = cn.proprio; entrou = true; tentativas = 0;
          if (!E.aberto(j)) { status(c, `${E.nome}: encerrado · ${lutas} lutas`); marcarHoje(c, E.marca); await dorme(E.aprende ? 1500 : 8000); if (noMapaDe(j, E.mapa)) await irCastelo(j); break; }
          if (!cn.carregado || cn.transferindo || !eu) { status(c, E.nome + ': carregando o mapa'); await dorme(1000); continue; }
          if (campoMorto(eu) || ((cn.terraSonhos && cn.terraSonhos._estado) & 1)) { alvo = null; status(c, E.nome + ': esperando renascer'); await dorme(1000); continue; }
          if (cn._coleta || (cn.evento && cn.evento._coleta)) { if (E.aprende && alvo && !coletou) { coletou = true; anotaNo(alvo, true); } desde = visto = Date.now(); status(c, E.nome + ': colhendo'); await dorme(700); continue; }
          const time = (eu.ficha && eu.ficha.teamId) | 0, livre = n => [1, 19, 20].includes(n.state) && !(ehMonstro(n) && (n.param1 | 0) > 0 && (n.param1 | 0) === time);
          const nos = (cn.nos || []).filter(n => livre(n) && !((evitar.get(n.id) || 0) > Date.now()) && !(E.aprende && noInutil(n)));
          const p = E.plano(j, nos, visto, c);
          if (p.fim) { status(c, `${E.nome}: coleta feita ✔`); marcarHoje(c, E.marca); await irCastelo(j); break; }
          if (alvo && !p.alvos.includes(alvo)) alvo = null;                     // morreu, foi pego por outro ou a prioridade mudou
          if (alvo && Date.now() - desde > (E.aprende ? 12000 : 25000)) { if (E.aprende && !coletou) anotaNo(alvo, false); evitar.set(alvo.id, Date.now() + 30000); alvo = null; continue; }   // não deu: tenta outro
          const pos = n => { const v = n.view && !n.view.destroyed ? n.view : n; return Math.hypot(v.x - eu.x, v.y - eu.y); };
          if (!alvo && p.alvos.length) { alvo = p.alvos.slice().sort((a, b) => pos(a) - pos(b))[0]; desde = Date.now(); visita = 0; coletou = false; }
          status(c, `${E.nome}: ${p.txt}`);
          if (alvo) { visto = Date.now(); if (Date.now() - visita > (eu.parado ? 3000 : 6000)) { visita = Date.now(); cn.visitarNo(alvo); } await dorme(600); continue; }
          if (p.parado) { visto = Date.now(); await dorme(1000); continue; }
          if (Date.now() - ultAndar > 8000) { ultAndar = Date.now(); for (let i = 0; i < 8; i++) if (cn.perseguirAte(Math.random() * cn.mapa.largura, Math.random() * cn.mapa.altura) === 'anda') break; }
          await dorme(1000); continue;
        }
        // fora do mapa
        if (!E.aberto(j)) { if (entrou) marcarHoje(c, E.marca); status(c, E.nome + (entrou ? `: encerrado · ${lutas} lutas` : ': não está aberto')); break; }
        if (Date.now() - ultEntrada < 10000) { await dorme(1000); continue; }
        if (tentativas >= 5) { status(c, E.nome + ': não consegui entrar — tento de novo daqui a pouco'); break; }
        if (cena(j) !== 'castelo') { await irCastelo(j); await dorme(1000); }
        tentativas++; ultEntrada = Date.now(); status(c, E.nome + ': entrando'); E.entrar(j); await esperaCena(j, ['campanha', 'batalha'], 12000);
      } catch (e) { status(c, E.nome + ': ' + e.message); await dorme(3000); }
    }
    if (!ativo()) status(c, 'Parado');
  }
  const loopBossGuilda = (c, ativo) => loopEventoGuilda(c, ativo, EVENTO_BOSS);
  const loopEremiterio = (c, ativo) => loopEventoGuilda(c, ativo, EVENTO_EREMITERIO);
  const loopAltar = (c, ativo) => loopEventoGuilda(c, ativo, EVENTO_ALTAR);

  // ---------- Piloto automático (Vanguarda) ----------
  // Cada conta faz sozinha as tarefas marcadas para ela. Ordem: chefão aberto > eremitério e boss da guilda > campo > arena/coliseu no horário > diárias > arredores > campanha.
  // ---------- Missão de Ciclo (200 por semana) ----------
  // Faz de verdade o que dá (soldados, ouro e itens podem ser gastos) e só paga o que não consegue fazer:
  // 10 diamantes VINCULADOS por missão, até CICLO_LIMITE por semana em cada conta. Nunca usa os diamantes comuns.
  const CICLO_TOTAL = 200, CICLO_CUSTO = 10, CICLO_LIMITE = 500, CICLO_NPC = 17, CICLO_ITEM = 2131021;
  const chaveCiclo = id => `painelLR_${id}_ciclo200`;
  // n = missões feitas na semana. Quando o número do jogo cai, a semana virou e o gasto recomeça do zero
  function cicloSemana(id, n) {
    let s = null; try { s = JSON.parse(localStorage.getItem(chaveCiclo(id)) || 'null'); } catch (_) {}
    s = s || { n: 0, gasto: 0 }; if (n != null && n < s.n) s = { n: 0, gasto: 0 };
    if (n != null) s.n = n; localStorage.setItem(chaveCiclo(id), JSON.stringify(s)); return s;
  }
  const cicloGastou = (id, x = 1) => { const s = cicloSemana(id); s.gasto = Math.max(0, s.gasto + x * CICLO_CUSTO); localStorage.setItem(chaveCiclo(id), JSON.stringify(s)); };
  const cicloFeitas = j => Math.min(CICLO_TOTAL, (j.rotina && j.rotina.rewardNum0) | 0);
  function cicloPode(c) {
    try { const j = c.jogo; return !!j.rotina && (j.jogador.nivel | 0) >= 35 && cicloFeitas(j) < CICLO_TOTAL && !(j.mopup && j.mopup.isMopup); } catch (_) { return false; }
  }
  const cicloTemItem = j => j.mochila.quantidade(CICLO_ITEM) > 0;
  const cicloVinculado = j => cicloTemItem(j) || (+j.jogador.diamantesVinculados || 0) >= CICLO_CUSTO;
  const NOME_CICLO = { 1: 'recrutar soldados', 2: 'fortalecer equipamento', 3: 'inserir gema', 4: 'coletar plantas', 6: 'comprar cosmos', 9: 'contribuir na guilda', 12: 'treino QTE', 15: 'Mata-Rato', 16: 'entregar carta', 17: 'derrotar monstros', 18: 'monstros da campanha', 19: 'entregar item', 20: 'sacrificar Einherjar' };
  // na ilha o monstro pode não ser do tipo comum (41/42): vale o tipo do monstro que a missão aponta e, sem ele, tudo o que não é personagem, portal, planta ou enfeite
  const NAO_LUTA = new Set([40, 61, 62, 63, 67, 71, 91, 92, 111, 141, 171, 191, 192, 193, 194, 195, 196, 197, 202, 203, 204, 205, 206, 207, 1001, 1002, 1003, 1101, 1102, 99998, 99999]);
  // os Einherjars selvagens são do mesmo tipo das plantas (91), só que com resource 1; as plantas têm resource 2
  const einherjarSelvagem = n => n.tipo === 91 && n.resource === 1;
  function monstrosDaIlha(nos, base) {
    const selvagens = nos.filter(einherjarSelvagem); if (selvagens.length) return selvagens;
    const luta = nos.filter(n => !NAO_LUTA.has(n.tipo | 0)), iguais = base && !NAO_LUTA.has(base.tipo | 0) ? luta.filter(n => n.tipo === base.tipo) : [];
    const nome = iguais.filter(n => n.nome === base.nome); if (nome.length) return nome; if (iguais.length) return iguais;
    const comuns = luta.filter(n => n.tipo !== 41); return comuns.length ? comuns : luta;
  }
  const resumoNos = nos => { const m = new Map(); for (const n of nos || []) { const k = `${n.tipo}/${n.state}/r${n.resource}`; m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([k, v]) => k + '×' + v).join(' '); };
  async function loopCiclo(c, ativo) {
    let j = c.jogo; const ini = Date.now(); c.__cicloPausa = 0; c.__cicloFim = false;
    const vale = () => ativo() && jogoSync(c.frame) === j;   // a aba recarregou: larga o que fazia e recomeça com o jogo novo
    const ate = async (ok, ms, passo = 250) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (ok()) return true; if (!vale()) return !!ok(); await dorme(passo); } return !!ok(); };
    const rot = () => j.rotina, feitas = () => cicloFeitas(j), atual = () => rot().atual;
    const info = () => { const s = cicloSemana(c.id, feitas()); return `${feitas()}/${CICLO_TOTAL} · ${s.gasto} diamantes`; };
    const diz = txt => status(c, `Ciclo ${info()}: ${txt}`);
    const pronta = r => { try { return rot().completa(r); } catch (_) { return false; } };
    const cond = r => (r.temp.conditionList || [])[0] || {}, contagem = r => ((r.info && r.info.cond) || [0])[0] | 0;
    const mapaAtual = () => cena(j) === 'ceu' ? 10000 : cena(j) === 'campanha' ? (j.cena.mapaId | 0) : 0;
    const andar = async onde => (await importar(c, 'dados/missoes_ir.js')).andarAteNoDeMapa(j, onde);
    // anda até o personagem do Reino do Céu e espera a conversa abrir
    async function irNpc(id) {
      const dlg = () => { const d = j.janelas && j.janelas.get && j.janelas.get('dialogoNo'); return d && !d.destroyed && d.no && d.no.id === id ? d : null; };
      const t0 = Date.now(); let ult = 0;
      while (vale() && Date.now() - t0 < 120e3) {
        if (dlg()) return dlg();
        if (cena(j) === 'sala') await irCastelo(j);
        const parado = cena(j) !== 'ceu' || !j.cena.proprio || j.cena.proprio.parado;
        if (Date.now() - ult > (parado ? 6000 : 25000)) { ult = Date.now(); await andar('10000,' + id); }
        await dorme(300);
      }
      return null;
    }
    let porQueNao = '';   // por que não deu para fazer: vai para o log junto do pagamento
    const naoDa = m => { porQueNao = m; return false; };
    const FAZER = {
      async 16(r, q) { const d = await irNpc(q.Para1 | 0); if (!d) return false; await dorme(400); try { d.fechar(); } catch (_) {} rot().concluirConversa(); return ate(() => pronta(r) || atual() !== r, 6000); },
      17: (r, q) => naIlha(r, q, false),
      4: (r, q) => naIlha(r, q, true),
      async 1(r, q) {
        const ex = j.exercitoPronto ? await j.exercitoPronto() : j.exercito, tipo = +q.Para1, p = ex.quartel.get(tipo); if (!p || !p.templateInfo) return naoDa('tropa não liberada no quartel');
        const tem = () => ((ex.castelo.get(tipo) || {}).ownPawns) | 0, falta = (+q.Para2) - tem(); if (falta <= 0) return ate(() => pronta(r), 3000);
        const livre = () => (j.jogador.populacaoMax | 0) - (j.jogador.populacao | 0), preciso = falta * (p.needPopulation || 1);
        if (livre() < preciso) {   // abre espaço: dispensa só o necessário da reserva do castelo, do soldado mais fraco para o mais forte; nunca o tipo que está no exército
          const noExercito = new Set(Object.values(ex.vagas || {}).filter(v => v && v.ownPawns > 0).map(v => v.templateId));
          const reserva = [...ex.castelo.entries()].filter(([s, x]) => +s !== tipo && x && x.ownPawns > 0 && x.templateInfo && !noExercito.has(x.templateId)).map(e => e[1]).sort((a, b) => (+a.templateInfo.Level || 0) - (+b.templateInfo.Level || 0));
          const cabe = reserva.reduce((s, x) => s + x.ownPawns * (x.needPopulation || 1), 0); if (livre() + cabe < preciso) return naoDa(`quartel cheio (${livre()} livres de ${preciso})`);
          for (const x of reserva) {
            const antes = livre(); if (antes >= preciso) break; if (!vale() || atual() !== r) return false;
            const n = Math.min(x.ownPawns, Math.ceil((preciso - antes) / (x.needPopulation || 1))); diz(`recrutar soldados: abrindo espaço, dispensa ${n} de ${x.nome || 'outra tropa'}`);
            ex.sendDismissPawn(x.templateId, n); if (!await ate(() => livre() > antes, 5000)) return naoDa('o jogo não liberou espaço no quartel');
          }
          if (livre() < preciso) return naoDa('quartel cheio');
        }
        ex.sendRecruitPawn(p.templateId, falta); return ate(() => pronta(r) || atual() !== r, 6000);
      },
      async 9(r, q) {
        if (!temGuilda(j)) return false; const ouro = Math.max(1, (+q.Para2) - contagem(r)) * 1000; if ((+j.jogador.ouro || 0) < ouro) return false;
        j.guilda.contribuir(ouro, 0); return ate(() => pronta(r) || atual() !== r, 6000);
      },
      async 6(r, q) {
        const d = j.destino; if (!d) return false;
        for (let i = 0; i < 6 && vale() && atual() === r && !pronta(r); i++) {
          if (!((j.jogador.starFreeCount | 0) > 0) && (+j.jogador.ouro || 0) < 2e4) return false;
          if (d.bandeja.size >= 18) { try { d.coletarTudo(false); } catch (_) {} if (!await ate(() => d.bandeja.size < 18, 3000)) return false; }
          const n = contagem(r); d.consultar(0); if (!await ate(() => contagem(r) > n || pronta(r) || atual() !== r, 5000)) return false;
        }
        return pronta(r) || atual() !== r;
      },
      2: (r, q) => naForja(r, equip => (+equip.tpl.StrengthenMax || 0) > (equip.strengthenGrade | 0) + 3 && (equip.strengthenGrade | 0) <= 6, async () => {
        for (let i = 0; i < 12 && vale() && atual() === r && !pronta(r); i++) {
          const n = contagem(r); j.socket.enviar(5150, new Uint8Array(0)); if (!await ate(() => contagem(r) > n || pronta(r) || atual() !== r, 4000)) return;
        }
      }),
      async 3(r) {
        const tpl = id => j.mochila.template(id), ouro = () => +j.jogador.ouro || 0;
        const gemas = () => j.mochila.geral().filter(x => x.tpl && +x.tpl.SonType === 205 && !x.isLock).sort((a, b) => (+a.tpl.Property2 || 0) - (+b.tpl.Property2 || 0));
        const cabe = (e, g) => (e.join || []).includes(0) && !(e.join || []).some(x => x > 0 && +((tpl(x) || {}).Property1) === +g.tpl.Property1);
        const tirar = pos => j.socket.enviar(5152, new (j.Escritor)().int(1, pos).bool(2, false).fim());
        const por = async equip => {
          const g = gemas().find(x => cabe(equip, x)); if (!g) return; const pos = equip.join.indexOf(0) + 1;
          j.socket.enviar(5151, new (j.Escritor)().int(3, g.bagType).int(4, g.pos).int(5, pos).fim());
          return await ate(() => pronta(r) || atual() !== r, 5000) ? { pos, custo: +g.tpl.Property3 || 0 } : null;
        };
        if (j.mochila.geral().some(e => e.tpl && +e.tpl.MasterType === 1 && e.bind && !e.isLock && gemas().some(g => cabe(e, g))))
          return naForja(r, e => gemas().some(g => cabe(e, g)), async equip => { const f = await por(equip); if (f && ouro() >= f.custo) { tirar(f.pos); await dorme(1200); } });   // tira a gema de volta
        // sem gema solta ou sem encaixe livre: tira a gema de um equipamento da mochila e põe a mesma de volta
        const presa = e => (e.join || []).findIndex(x => x > 0 && +((tpl(x) || {}).SonType) === 205 && ouro() >= (+tpl(x).Property3 || 0));
        const ok = await naForja(r, e => presa(e) >= 0, async equip => {
          const i = presa(equip), id = equip.join[i], agora = () => j.mochila.porPOB(0, 0, 0);
          const solta = () => gemas().find(g => g.templateId === id), tinha = j.mochila.quantidade(id); tirar(i + 1);
          if (!await ate(() => { const e = agora(); return e && (e.join || [])[i] === 0 && j.mochila.quantidade(id) > tinha && solta(); }, 5000)) return;
          const g = solta(); j.socket.enviar(5151, new (j.Escritor)().int(3, g.bagType).int(4, g.pos).int(5, i + 1).fim()); await ate(() => pronta(r) || atual() !== r, 5000);
        });
        return ok || naoDa(gemas().length ? 'nenhum equipamento vinculado da mochila com encaixe' : 'nenhuma gema na mochila');
      },
      async 19(r) { return ate(() => pronta(r), 2500); },   // só se o item pedido já está na mochila
    };
    // Ferreiro: só usa equipamento da mochila, já vinculado e destrancado (nunca o que o herói está vestindo) e devolve no fim
    async function naForja(r, serve, acao) {
      const m = j.mochila, naOficina = () => m.porPOB(0, 0, 0);
      const mover = (it, bolsa) => j.socket.enviar(5005, new (j.Escritor)().int(1, it.bagType).int(2, it.objectId).int(3, it.pos).int(4, bolsa).int(5, 0).int(6, 0).int(7, 1).fim());
      if (j.janelas && j.janelas.has && j.janelas.has('forja')) return false;   // a pessoa está usando o Ferreiro
      if (m.lista(0).length) return false;
      const custo = it => ((it.strengthenGrade | 0) + 1) * 1000 + (+it.tpl.NeedGrades || 0);
      const equip = m.geral().filter(x => x.tpl && +x.tpl.MasterType === 1 && x.bind && !x.isLock && serve(x)).sort((a, b) => custo(a) - custo(b))[0]; if (!equip) return false;
      mover(equip, 0); if (!await ate(naOficina, 4000)) return false;
      try { await acao(naOficina()); } finally { for (const it of m.lista(0)) mover(it, 1); await dorme(600); }
      return pronta(r) || atual() !== r;
    }
    // Ilha dos Einherjars: monstros (tipo 17) ou plantas (tipo 4)
    async function naIlha(r, q, planta) {
      const [mapa, no] = String(q.Para4 || '').split(',').map(Number), t0 = Date.now(), evitar = new Map();
      let ultIr = 0, alvo = null, desde = 0, visita = 0, avanco = Date.now(), cont = -1, ultAndar = 0, vezes = 0, chegou = 0, anotado = false;
      const total = () => planta ? j.mochila.quantidade(+q.Para1) : contagem(r);
      while (vale() && atual() === r && !pronta(r)) {
        if (total() !== cont) { cont = total(); avanco = Date.now(); alvo = null; chegou = 0; }
        if (chegou && Date.now() - chegou > 100e3 || Date.now() - avanco > 4 * 60e3 || Date.now() - t0 > 20 * 60e3) return false;   // travou: paga e segue
        diz(`${NOME_CICLO[planta ? 4 : 17]} (${cont}/${q.Para2})`);
        if (cena(j) === 'batalha') { chegou = 0; avanco = Math.max(avanco, Date.now() - 60e3); alvo = null; await dorme(700); continue; }
        if (mapaAtual() !== mapa) {
          if (cena(j) === 'sala') await irCastelo(j);
          if (Date.now() - ultIr > 25000) { ultIr = Date.now(); await andar(q.Para4); }
          await dorme(500); continue;
        }
        const cn = j.cena, eu = cn.proprio; if (!cn.carregado || cn.transferindo || !eu || campoMorto(eu)) { await dorme(500); continue; }
        if (cn._coleta || (cn.evento && cn.evento._coleta)) { desde = Date.now(); await dorme(400); continue; }
        if (!chegou) chegou = Date.now();
        if (!anotado && Date.now() - chegou > 20000) {   // 20 s na ilha sem lutar nem coletar: deixa no log o que havia no mapa
          anotado = true; diz(`${NOME_CICLO[planta ? 4 : 17]} demorando · mapa ${mapa} · alvo ${alvo ? `${alvo.tipo}/${alvo.state} #${alvo.campDataId || alvo.id} param1=${alvo.param1} a ${Math.round(Math.hypot(alvo.x - eu.x, alvo.y - eu.y))}` : 'nenhum'} · eu ${eu.estado}/${eu.parado ? 'parado' : 'andando'} · nós ${resumoNos(cn.nos)}`);
        }
        const ids = n => String(n.param4 || '').split(',').map(Number), nos = (cn.nos || []).filter(n => [1, 19, 20].includes(n.state) && !((evitar.get(n.id) || 0) > Date.now()));
        const base = (cn.nos || []).find(n => (n.campDataId || n.id) === no);
        let l = planta ? nos.filter(n => n.tipo === 91 && n.resource !== 1 && ids(n).includes(+r.temp.TemplateId)) : monstrosDaIlha(nos, base);
        if (planta && !l.length) l = nos.filter(n => n.tipo === 91 && n.resource !== 1 && base && n.nome === base.nome);
        if (alvo && !l.includes(alvo)) alvo = null;
        if (alvo && Date.now() - desde > (eu.parado ? 25000 : 60000)) { evitar.set(alvo.id, Date.now() + 45000); alvo = null; continue; }
        const dist = n => { const v = n.view && !n.view.destroyed ? n.view : n; return Math.hypot(v.x - eu.x, v.y - eu.y); };
        if (!alvo && l.length) { alvo = l.slice().sort((a, b) => dist(a) - dist(b))[0]; desde = Date.now(); visita = vezes = 0; }
        if (alvo) {
          if (Date.now() - visita > (eu.parado ? 2000 : 5000)) {
            visita = Date.now(); vezes++;
            // já encostado e a luta não começou: avisa o servidor direto, como o jogo faz ao chegar no monstro
            if (!planta && vezes > 1 && eu.parado && dist(alvo) < 100 && cn._mensagemChegada) cn._mensagemChegada(alvo);
            else if (!planta && vezes % 2 === 0 && cn.andarAtaque) cn.andarAtaque(alvo);   // o monstro anda: persegue a posição atual
            else cn.visitarNo(alvo);
          }
        }
        else if (Date.now() - ultAndar > 10000) { ultAndar = Date.now(); await andar(q.Para4); }   // nada por perto: vai ao ponto da missão
        await dorme(400);
      }
      return pronta(r) || atual() !== r;
    }
    // paga UMA missão com diamantes vinculados. Devolve o motivo quando não pode
    async function pagar(r) {
      const s = cicloSemana(c.id, feitas()), item = cicloTemItem(j);
      if (!cicloPodePagar(c.id)) return 'precisa pagar, e a caixinha dos diamantes está desmarcada';
      if (!item && s.gasto + CICLO_CUSTO > CICLO_LIMITE) return `chegou ao limite de ${CICLO_LIMITE} diamantes da semana`;
      if (!cicloVinculado(j)) return 'faltam diamantes vinculados (os comuns não são usados)';
      diz('pagando ' + (NOME_CICLO[+cond(r).CondictionType] || 'a missão') + (porQueNao ? ` · ${porQueNao}` : '')); porQueNao = ''; const n = feitas(), tinha = +j.jogador.diamantesVinculados || 0;
      if (!item) cicloGastou(c.id);   // conta antes de enviar: na dúvida, nunca passa do limite
      rot().concluirJa(true);
      if (await ate(() => atual() !== r || feitas() > n || pronta(r), 8000) || !vale()) return '';
      if (!item && (+j.jogador.diamantesVinculados || 0) >= tinha) cicloGastou(c.id, -1);   // não cobrou: devolve à conta do limite
      return 'o jogo não aceitou o pagamento';
    }
    let semMissao = 0;
    const parar = (txt, min) => { diz(txt); c.__cicloPausa = min * 60e3; };
    while (ativo()) {
      const novo = await pegarJogo(c.frame).catch(() => null); if (!novo) { status(c, 'Ciclo: esperando o jogo carregar'); await dorme(2000); continue; }
      j = c.jogo = novo; placar(c).v = feitas();
      if (cena(j) === 'batalha') { await dorme(1000); continue; }
      if (feitas() >= CICLO_TOTAL) { parar('as 200 da semana estão feitas ✔', 30); break; }
      if (Date.now() - ini > 60 * 60e3) { c.__cicloPausa = 0; break; }   // de hora em hora deixa o piloto cuidar da fazenda e do resto
      const r = atual();
      if (!r) {
        diz('pegando a próxima missão');
        if (semMissao >= 4) { parar('o jogo não entregou outra missão — tento de novo mais tarde', 30); break; }
        rot().aceitar(); if (await ate(() => !!atual(), 2500)) { semMissao = 0; continue; }
        const d = await irNpc(CICLO_NPC); if (d) { rot().aceitar(); await ate(() => !!atual(), 4000); try { d.fechar(); } catch (_) {} }
        semMissao = atual() ? 0 : semMissao + 1; continue;
      }
      semMissao = 0;
      if (pronta(r)) {
        const n = feitas(); rot().entregar(); if (await ate(() => atual() !== r || feitas() > n, 5000)) { r.__entregas = 0; continue; }
        if ((r.__entregas = (r.__entregas | 0) + 1) < 4) continue; parar('o jogo não aceitou a entrega — tento de novo mais tarde', 15); break;
      }
      const q = cond(r), tipo = +q.CondictionType; let ok = false;
      if (FAZER[tipo] && !r.__naoDeu) { diz(NOME_CICLO[tipo] || 'missão'); porQueNao = ''; try { ok = await FAZER[tipo](r, q); } catch (e) { console.warn('[painelLR] ciclo', tipo, e); } if (!ativo()) break; if (!vale()) continue; }
      if (ok || atual() !== r || pronta(r)) continue;
      r.__naoDeu = true; const motivo = await pagar(r);
      if (motivo) { c.__cicloFim = /limite|faltam|caixinha/.test(motivo); parar(`parado em "${NOME_CICLO[tipo] || r.temp.Title}": ${motivo}`, 15); r.__naoDeu = false; toast(`${c.nome}: Missão de Ciclo parada — ${motivo}`); break; }
    }
    if (!ativo()) status(c, 'Parado');
  }

  // Só a Missão de Ciclo, pelo botão em Recursos: segue até fechar as 200, acabar o limite de diamantes ou a pessoa parar
  async function loopCicloSolo(c, ativo) {
    while (ativo()) {
      const j = jogoSync(c.frame);
      if (!j || !j.jogador || !j.rotina) { status(c, 'Ciclo: esperando o jogo carregar'); await dorme(2000); continue; }
      c.jogo = j;
      if ((j.jogador.nivel | 0) < 35) { status(c, 'Ciclo: só a partir do nível 35'); return; }
      if (cicloFeitas(j) >= CICLO_TOTAL) { status(c, 'Ciclo: as 200 da semana estão feitas ✔'); return; }
      if (!cicloPode(c)) { status(c, 'Ciclo: esperando a campanha automática terminar'); await dorme(3000); continue; }
      await loopCiclo(c, ativo); if (!ativo() || c.__cicloFim) return;
      const t0 = Date.now(), ms = c.__cicloPausa | 0; if (cicloFeitas(c.jogo) >= CICLO_TOTAL) return;
      while (ativo() && Date.now() - t0 < ms) await dorme(1000);   // o jogo não respondeu: espera e tenta de novo
    }
    status(c, 'Parado');
  }
  // gasta diamantes vinculados: em cada conta começa desmarcada
  function cicloConhecer(id) {
    cfg.cicloVistas = cfg.cicloVistas || []; if (cfg.cicloVistas.includes(id)) return;
    cfg.cicloVistas.push(id); cfg.excluidas = cfg.excluidas || {}; for (const k of ['ciclo', 'cicloDiamantes']) cfg.excluidas[k] = [...new Set([...(cfg.excluidas[k] || []), id])];
    salvarCfg();
  }
  const cicloPodePagar = id => { cicloConhecer(id); return !excluidas('cicloDiamantes').has(id); };
  // a mesma caixinha vale para o piloto e para o botão em Recursos
  const caixaDiamantes = l => { l.forEach(x => cicloConhecer(x.id)); return `<div class="rot" style="margin-top:10px">Gastar até ${CICLO_LIMITE} diamantes vinculados por semana</div><small class="aviso gasta">Marque as contas que podem pagar 10 diamantes vinculados nas missões que ele não consegue fazer, até ${CICLO_LIMITE} por semana em cada conta. Desmarcada, ele para nessas missões e avisa. Nunca usa os diamantes comuns.</small><div class="chips">${caixaTodas('cicloDiamantes')}${l.map(x => caixaConta('cicloDiamantes', x)).join('')}</div>`; };
  const TAREFAS_PILOTO = [['chefao', 'Chefão Global'], ['eremiterio', 'Eremitério da guilda'], ['bossGuilda', 'Boss da guilda (Terra dos Sonhos)'], ['campo', 'Campo de Batalha'], ['pvp', 'Arena e Coliseu'], ['mina', 'Mina de Ametista'], ['diarias', 'Missões diárias'], ['arredores', 'Arredores (astrolábio)'], ['campanha', 'Campanha'], ['fazenda', 'Fazenda'], ['ciclo', 'Missão de Ciclo (200 por semana)'], ['planos', 'Bot de Planos'], ['natal', 'Evento de Natal'], ['altar', 'Altar Divino da guilda']];
  const AVISO_PILOTO = {
    chefao: 'Entra quando abre', eremiterio: 'Quando a guilda abre, 1 vez por dia', bossGuilda: 'Quando a guilda abre, 1 vez por dia, depois do Eremitério',
    campo: 'Começa desmarcado em conta nova', pvp: 'Arena 11–13h e 19–21h · Coliseu 9–11h e 21–23h', diarias: '!Pode gastar diamantes vinculados nas missões de ciclo', ciclo: '!Gasta soldados, ouro e itens. Com o quartel cheio, dispensa os soldados mais fracos da reserva para recrutar. Diamantes, só se você marcar a caixinha de diamantes abaixo.',
    campanha: '!Pode gastar diamantes vinculados', planos: '!Gasta coordenações e exclui planos', natal: 'Precisa da equipe completa e online', altar: 'Opcional, começa desmarcado',
  };
  const avisoPiloto = t => { const a = AVISO_PILOTO[t]; return a ? `<small class="aviso${a[0] === '!' ? ' gasta' : ''}">${a.replace('!', '')}</small>` : ''; };
  // Planos gasta itens e exclui planos: começa desmarcado em toda conta nova
  function pilotoConhecer(id) {
    cfg.pilotoCicloVistas = cfg.pilotoCicloVistas || [];   // Missão de Ciclo gasta diamantes vinculados: só roda se a pessoa marcar
    if (!cfg.pilotoCicloVistas.includes(id)) { cfg.pilotoCicloVistas.push(id); cfg.excluidas = cfg.excluidas || {}; cfg.excluidas.p_ciclo = [...new Set([...(cfg.excluidas.p_ciclo || []), id])]; salvarCfg(); }
    cfg.pilotoAltarVistas = cfg.pilotoAltarVistas || [];   // Altar Divino é opcional: começa desmarcado
    if (!cfg.pilotoAltarVistas.includes(id)) { cfg.pilotoAltarVistas.push(id); cfg.excluidas = cfg.excluidas || {}; cfg.excluidas.p_altar = [...new Set([...(cfg.excluidas.p_altar || []), id])]; salvarCfg(); }
    cfg.pilotoCampoVistas = cfg.pilotoCampoVistas || [];   // Campo de Batalha também começa desmarcado: só entra se a pessoa marcar
    if (!cfg.pilotoCampoVistas.includes(id)) { cfg.pilotoCampoVistas.push(id); cfg.excluidas = cfg.excluidas || {}; cfg.excluidas.p_campo = [...new Set([...(cfg.excluidas.p_campo || []), id])]; salvarCfg(); }
    cfg.pilotoVistas = cfg.pilotoVistas || []; if (cfg.pilotoVistas.includes(id)) return;
    cfg.pilotoVistas.push(id); cfg.excluidas = cfg.excluidas || {}; cfg.excluidas.p_planos = [...new Set([...(cfg.excluidas.p_planos || []), id])]; salvarCfg();
  }
  // automações desabilitadas: continuam no menu com o nome riscado, mas nada consegue ligar. Para voltar, é só tirar daqui
  const DESLIGADAS = new Set(['campo', 'pvp', 'natal']);
  const pilotoFaz = (id, t) => { pilotoConhecer(id); return !DESLIGADAS.has(t) && !excluidas('p_' + t).has(id); };
  const chavePeriodo = (dia, nome) => dia + '|' + nome + '|' + (new Date().getHours() < 15 ? 'manha' : 'noite');
  const pilotoMemo = new Map();   // "conta|tarefa" → { chave, ate }
  function pilotoPronto(id, t, chave) { const x = pilotoMemo.get(id + '|' + t); return !x || (chave != null ? x.chave !== chave : Date.now() >= x.ate); }
  // Arena/Coliseu: sem adversário não é "feito": descansa 5, 10 e depois 20 min e volta, no mesmo horário
  const pvpFalhas = new Map();
  function pvpPronto(id, chave) { const x = pilotoMemo.get(id + '|pvp'); return !x || x.chave !== chave || Date.now() >= x.ate; }
  function pvpDescanso(id, chave, lutou) {
    const a = pvpFalhas.get(id), n = lutou || !a || a.chave !== chave ? 0 : a.n + 1; pvpFalhas.set(id, { chave, n });
    return [5, 10, 20][Math.min(n, 2)] * 60e3;
  }
  // tarefas sem hora marcada: dão lugar quando abre algo com horário
  const SEM_HORARIO = ['diarias', 'arredores', 'campanha', 'fazenda', 'ciclo', 'planos'];
  // A guilda abre o Eremitério e depois o boss: primeiro coleta no Eremitério, depois vai ao boss.
  // Se o boss já está com menos de 15 min, ele não espera a coleta acabar.
  const bossChama = c => pilotoFaz(c.id, 'bossGuilda') && pilotoPronto(c.id, 'bossGuilda') && bossGuildaPode(c);
  const bossAcabando = c => { if (!bossChama(c)) return false; const f = Date.parse(String(c.jogo.guilda.emeDreamInfo.endTime || '').replace(' ', 'T')); return f > 0 && f - agoraJogo(c.jogo) < 15 * 60e3; };
  const eremChama = c => pilotoFaz(c.id, 'eremiterio') && pilotoPronto(c.id, 'eremiterio') && eremiterioPode(c);
  const guildaChama = c => eremChama(c) || bossChama(c) || (pilotoFaz(c.id, 'altar') && pilotoPronto(c.id, 'altar') && altarPode(c));
  // Natal: equipe completa e online, horário aberto e idas do dia faltando
  const natalAtivo = c => { try { return !!c.jogo.equipeNatal.ativa; } catch (_) { return false; } };
  function natalPode(c) {
    try {
      const m = c.jogo.equipeNatal; if (!m) return false; if (m.ativa) return true;
      const e = m.estado || {}, eq = e.equipe; if (!eq || !(e.horario || {}).aberto) return false;
      const mb = eq.membros || [];
      return mb.length >= (e.jogadores || 4) && mb.every(x => x.online !== false) && idasHoje(c.id) < Math.max(1, +cc(c, 'natalIdas') || 2);
    } catch (_) { return false; }
  }
  function pilotoEscolher(c, agora = pvpAgora(), dia = diaJogo()) {
    const j = c.jogo, id = c.id;
    let chefe = false; try { chefe = !!j.chefeMundial.aberto(); } catch (_) {}
    if (pilotoFaz(id, 'natal') && natalAtivo(c)) return 'natal';
    if (pilotoFaz(id, 'chefao') && chefe && pilotoPronto(id, 'chefao')) return 'chefao';
    if (eremChama(c) && !bossAcabando(c)) return 'eremiterio';
    if (bossChama(c)) return 'bossGuilda';
    if (pilotoFaz(id, 'altar') && pilotoPronto(id, 'altar') && altarPode(c)) return 'altar';
    if (pilotoFaz(id, 'campo') && pilotoPronto(id, 'campo') && campoPode(c)) return 'campo';
    if (pilotoFaz(id, 'natal') && pilotoPronto(id, 'natal') && natalPode(c)) return 'natal';
    if (pilotoFaz(id, 'pvp') && agora && pvpPronto(id, chavePeriodo(dia, agora))) return 'pvp';
    if (pilotoFaz(id, 'mina') && pilotoPronto(id, 'mina') && minaPode(c)) return 'mina';
    if (pilotoFaz(id, 'diarias') && pilotoPronto(id, 'diarias', dia)) return 'diarias';
    if (pilotoFaz(id, 'arredores') && pilotoPronto(id, 'arredores')) {
      const m = j.arqueologia || {};
      if ((j.jogador.nivel | 0) >= 15 && ((m.comprados | 0) + 30 - (m.explorados | 0) > 0 || (cc(id, 'arredoresMobs') && mobsFaltam(c) > 0))) return 'arredores';
    }
    if (pilotoFaz(id, 'campanha') && pilotoPronto(id, 'campanha') && ((j.jogador.fadiga | 0) >= 20 || (j.mopup && j.mopup.isMopup))) return 'campanha';
    if (pilotoFaz(id, 'fazenda') && j.fazenda && pilotoPronto(id, 'fazenda')) return 'fazenda';
    if (pilotoFaz(id, 'ciclo') && pilotoPronto(id, 'ciclo') && cicloPode(c)) return 'ciclo';
    if (pilotoFaz(id, 'planos') && pilotoPronto(id, 'planos') && j.planos && (j.planos.energyLeft | 0) > 0) return 'planos';
    return null;
  }
  async function loopPiloto(c, ativo) {
    const inst = {}; c.frame.__piloto = inst; c.__piloto = true;   // se a aba recarregar, só a instância nova continua
    const vivo = () => ativo() && c.frame.__piloto === inst;
    const chefeChama = () => { try { return pilotoFaz(c.id, 'chefao') && pilotoPronto(c.id, 'chefao') && !!c.jogo.chefeMundial.aberto(); } catch (_) { return false; } };
    while (vivo()) {
      const j = await pegarJogo(c.frame).catch(() => null);
      if (!j) { status(c, 'Piloto: esperando o jogo carregar'); await dorme(3000); continue; }
      c.jogo = j;
      try { j.chefeMundial.pedirEstados && j.chefeMundial.pedirEstados(); } catch (_) {}
      try { if (j.equipeNatal && pilotoFaz(c.id, 'natal') && Date.now() - (c.__natalVer || 0) > 60e3) { c.__natalVer = Date.now(); j.equipeNatal.enviar({ acao: 'ver' }); await dorme(800); } } catch (_) {}
      if (cena(j) === 'batalha') { await dorme(3000); continue; }
      if (!pilotoFaz(c.id, 'campo') && estaNoCampo(j.cena)) { status(c, 'Piloto: você está no Campo de Batalha — esperando sair'); await dorme(3000); continue; }
      if (DESLIGADAS.has('pvp') && cena(j) === 'sala' && j.cena.pvp) { status(c, 'Piloto: você está na sala da Arena/Coliseu — esperando sair'); await dorme(3000); continue; }
      const agora = pvpAgora(), dia = diaJogo(), t = pilotoEscolher(c, agora, dia);
      if (!t) { status(c, 'Piloto: tudo feito por agora — esperando a próxima tarefa'); await dorme(15000); continue; }
      let parou = false, iniTarefa = Date.now(); if (t === 'pvp') dividirNoPvp([c]);
      const segue = () => { if (!vivo()) return false; const noNatal = natalAtivo(c);
        if (t !== 'campo' && estaNoCampo(c.jogo.cena)) { parou = true; return false; }   // a pessoa entrou no Campo de Batalha: não atrapalha
        if (t !== 'natal' && noNatal && pilotoFaz(c.id, 'natal')) { parou = true; return false; }   // a ida começou: a equipe precisa de todos
        if (t === 'eremiterio' && bossAcabando(c)) { parou = true; return false; }
        if (['bossGuilda', 'altar', 'eremiterio'].includes(t)) return true;   // evento da guilda: 1 por dia, vai até o fim
        if (!['campo', 'chefao'].includes(t) && !noNatal && guildaChama(c)) { parou = true; return false; }
        if (SEM_HORARIO.includes(t) && !noNatal && pilotoFaz(c.id, 'pvp')) { const a = pvpAgora(); if (a && pvpPronto(c.id, chavePeriodo(diaJogo(), a))) { parou = true; return false; } }
        if (!['campo', 'chefao'].includes(t) && !noNatal && pilotoFaz(c.id, 'campo') && pilotoPronto(c.id, 'campo') && campoPode(c)) { parou = true; return false; }
        if (t !== 'chefao' && t !== 'campo' && !noNatal && chefeChama()) { parou = true; return false; }
        if (t === 'natal' && !noNatal && (!natalPode(c) || Date.now() - iniTarefa > 10 * 60e3)) return false;
        if (noNatal) iniTarefa = Date.now(); if (t === 'pvp' && pvpAgora() !== agora) return false; return true; };
      c.ativo = segue;
      const chavePvp = chavePeriodo(dia, agora); const lutas0 = placar(c).v + placar(c).d;
      try {
        await ({ chefao: loopChefao, pvp: loopPvp, diarias: loopDiarias, arredores: loopArredores, campanha: loopCampanha, fazenda: loopFazenda, campo: loopCampo, mina: loopMina, planos: loopBotPlanos, natal: loopNatal, bossGuilda: loopBossGuilda, eremiterio: loopEremiterio, altar: loopAltar, ciclo: loopCiclo })[t](c, segue);
      } catch (e) { status(c, 'Piloto: ' + e.message); await dorme(5000); }
      if (!vivo()) break;
      if (!parou) pilotoMemo.set(c.id + '|' + t, { chave: t === 'pvp' ? chavePvp : dia, ate: Date.now() + (t === 'pvp' ? pvpDescanso(c.id, chavePvp, placar(c).v + placar(c).d > lutas0) : t === 'bossGuilda' || t === 'altar' || t === 'eremiterio' ? 2 * 60e3 : t === 'ciclo' ? (c.__cicloPausa | 0) : t === 'chefao' ? 60e3 : t === 'campo' ? 3 * 60e3 : t === 'fazenda' ? 60 * 60e3 : 30 * 60e3) });
      try { if (['sala', 'campanha'].includes(cena(c.jogo)) && !(t !== 'campo' && estaNoCampo(c.jogo.cena))) await irCastelo(c.jogo); } catch (_) {}
      await dorme(2000);
    }
  }
  const pilotoTemTarefa = id => TAREFAS_PILOTO.some(([t]) => pilotoFaz(id, t));
  // com o piloto ligado, toda conta que entrar (ou ficar livre) começa sozinha
  setInterval(async () => {
    if (!cfg.pilotoLigado) return;
    try { for (const c of await contas()) if (cfg.pilotoLigado && !porConta.has(c.id) && pilotoTemTarefa(c.id)) rodarConta(c, 'piloto'); } catch (_) {}
  }, 8000);
  function ligarPiloto(sim) { cfg.pilotoLigado = !!sim; salvarCfg(); if (sim) { window.__botParar = false; pilotoMemo.clear(); pvpFalhas.clear(); } else parar('piloto'); desenhar(); }

  // ---------- controle ----------
  const LOOPS = () => ({ pvp: loopPvp, chefao: loopChefao, arredores: loopArredores, campanha: loopCampanha, diarias: loopDiarias, planos: loopBotPlanos, natal: loopNatal, multi: loopMultiplayer, fazenda: loopFazenda, campo: loopCampo, mina: loopMina, gloria: loopGloria, ciclo: loopCicloSolo, piloto: loopPiloto });
  // divide a tela se alguma conta que vai lutar quiser (ajuste por conta)
  function dividirNoPvp(lista) { if (!grade.on && blocosDasContas().itens.length > 1 && lista.some(c => cc(c, 'dividirPvp') !== false)) ligarGrade(true); }
  // Coliseu/Arena automático por conta, mesmo com o piloto desligado: começa sozinho uma vez por horário
  const pvpAutoFeito = new Map();
  setInterval(async () => {
    const nome = pvpAgora(); if (!nome || cfg.pilotoLigado || DESLIGADAS.has('pvp')) return;
    const chave = chavePeriodo(diaJogo(), nome);
    try {
      const l = (await contas()).filter(c => cc(c, 'pvpAuto') && !porConta.has(c.id) && !estaNoCampo(c.jogo.cena) && !lutaDeCampo(c.jogo) && pvpAutoFeito.get(c.id) !== chave); if (!l.length) return;
      window.__botParar = false; dividirNoPvp(l); for (const c of l) { pvpAutoFeito.set(c.id, chave); rodarConta(c, 'pvp'); }
    } catch (_) {}
  }, 10000);
  function rodarConta(c, modo) {
    if (DESLIGADAS.has(modo)) return;
    // a conta troca de automação: o token novo faz a anterior parar sozinha só nela
    const token = {}; porConta.set(c.id, { modo, token });
    const ativo = () => { const r = porConta.get(c.id); return !!r && r.token === token; };
    c.ativo = ativo; memoriaLeve(c, c.jogo, true);
    estado.placar.delete(c.id); const p = placar(c); p.modo = modo;
    LOOPS()[modo](c, ativo).catch(e => status(c, 'Erro: ' + e.message)).finally(() => { const r = porConta.get(c.id); if (r && r.token === token) { porConta.delete(c.id); atualizarModo(); desenhar(); } });
    atualizarModo(); desenhar();
  }
  async function iniciar(modo) {
    if (DESLIGADAS.has(modo)) { estado.msg = 'Esta automação está desabilitada.'; desenhar(); return; }
    estado.ultimoModo = modo; window.__botParar = false; if (modo === 'diarias') estado.resumo = {};
    if (modo === 'ciclo') for (const c of await contas()) cicloConhecer(c.id);
    const ex = excluidas(modo);
    const lista = (await contas()).filter(c => !ex.has(c.id));
    if (!lista.length) { estado.msg = 'Nenhuma conta marcada (ou logada) para esta automação.'; desenhar(); return; }
    estado.msg = '';
    if (modo === 'pvp') dividirNoPvp(lista);
    if (modo === 'natal' && !grade.on) ligarGrade(true);   // as contas precisam andar ao mesmo tempo
    for (const c of lista) rodarConta(c, modo);
    atualizarModo(); desenhar();
  }
  // parar(modo): só as contas daquela automação; parar(): todas
  function parar(modo) {
    if ((!modo || modo === 'piloto') && cfg.pilotoLigado) { cfg.pilotoLigado = false; salvarCfg(); }
    for (const [id, r] of [...porConta]) if (!modo || r.modo === modo) porConta.delete(id);
    if (!modo) window.__botParar = true;
    atualizarModo(); desenhar();
  }
  async function castelo() {
    parar();
    for (const c of await contas()) {
      try {
        const j = c.jogo;
        if (cena(j) === 'sala') { j.salas.sair(); await dorme(1500); }
        await j.entrarCastelo();
      } catch (e) { console.warn('castelo', c.nome, e); }
    }
  }

  // =====================================================================
  //  INTERFACE
  //  Trilho de ícones à direita + gaveta com as seções. F2 abre/fecha.
  // =====================================================================
  const ICON = {
    atualizar: '<path d="M20 12a8 8 0 1 1-2.500-5.800" stroke-width="2.600"/><path d="M21.500 1.800v6.700h-6.700z" fill="currentColor" stroke-width="1"/>',
    mina: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M5 11 7 4.500 10 1.500l2 4 2.500-2.500 3 3L19 11z" opacity="0.55"/><path d="M1 9.500h22l-1 2.500h-.6L19 19H5L2.600 12H2zM8 13l1.600 4M12 13v4"/><circle cx="7.500" cy="21" r="2"/><circle cx="16.500" cy="21" r="2"/></g>',
    campo: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M2.500 1h2.300v22H2.500z" opacity="0.6"/><path d="M6 2h16l-2.500 6.500L22 15l-4-1-2 2.500-3-2-3 2.500-4-1zM9.200 4.400v5.200l2.400 3h1.800l2.400-3V4.400l-2 1.900h-2.600z"/></g>',
    ganhos: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M2 22v-7l5-2.500V22z" opacity="0.5"/><path d="M9.500 22V10.500l5-2.500v14z" opacity="0.75"/><path d="M17 22V5l5-3.500V22z"/><path d="M6 1.500a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm-2 2.200 1.300 1.200h1.400L8 3.700v2.600L6 8.200 4 6.300z"/></g>',
    fazenda: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M11 19v-6.500C5.500 12.500 2.500 9 2 3c6 .3 9 3 10 7 .8-4.500 4-7.500 10-8-.3 6.500-3.500 10-9 10.300V19z"/><path d="M1.500 22.500c1.500-3.500 5-5 10.500-5s9 1.500 10.500 5z" opacity="0.55"/></g>',
    piloto: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M2.400 1l6 3.300-4.800 4.500zM21.600 1l-6 3.300 4.800 4.500z"/><path d="M12 3.600a9.400 9.400 0 1 0 0 18.800 9.400 9.400 0 0 0 0-18.800zm0 2.700a6.700 6.700 0 1 1 0 13.400 6.700 6.700 0 0 1 0-13.400z"/><path d="M5 11.400l5 .4a2.300 2.300 0 0 1 4 0l5-.4v2.400l-4.700.4a2.300 2.300 0 0 1-1.200 1.200V20h-2.200v-4.600a2.300 2.300 0 0 1-1.200-1.200L5 13.800z"/></g>',
    diarias: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M8 1h8v2.500h4.500V23h-17V3.500H8zM7 12.600l3.800 4.400L17.800 8l-1.900-1.300-5.300 6.900-1.900-2.300z"/></g>',
    pvp: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M2 1.500c7 1.500 13 7 15 12.500l2.800-1 .8 2-2.600 1.200 4 4.300-1.800 1.800-4.300-4-1.200 2.600-2-.8 1-2.800C8.500 15 3.500 9 2 1.500z"/><path d="M22 1.500c-1 4.500-3 8.300-5.600 11.200-1.400-2.400-3.400-4.600-5.700-6.500C14 3.900 17.800 2.300 22 1.500zM7.600 11.200c1.300 2.100 3 3.900 4.900 5.300l-2.200 1 .8 2.300-2 .8-1.200-2.600-4.300 4L1.800 20.200l4-4.300-2.600-1.200.8-2 2.800 1z" opacity="0.55"/></g>',
    chefao: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M4 .5l4 3.500 4-3.800L16 4l4-3.500-1 6.500H5z"/><g transform="translate(1.700 6.500) scale(.86 .78)"><path d="M2.6 1.5 8.3 6.8h7.4l5.7-5.3.5 10.4-3.9 4.4-3.6 5.9H9.6L6 16.3l-3.9-4.4zM6.4 10.9l4 2-.8 1.6-2.7-.9zM17.6 10.9l-4 2 .8 1.6 2.7-.9zM10.6 18.6h2.8L12 20.4z"/></g></g>',
    arredores: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M2.6999999999999993 13.5a9.3 9.3 0 1 0 18.6 0a9.3 9.3 0 1 0 -18.6 0zM5.1 13.5a6.9 6.9 0 1 0 13.8 0a6.9 6.9 0 1 0 -13.8 0z"/><path d="M10.3 2.2a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0z"/><path d="M16.800 8.700l-2.900 6.700-3.800-3.800z"/><path d="M7.200 18.300l2.900-6.700 3.800 3.800z" opacity="0.5"/></g>',
    campanha: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M17.500 1.500a4 4 0 1 0 3.500 5.900 3.400 3.400 0 0 1-3.500-5.900z"/><path d="M10 22l6.500-11L23.500 22z" opacity="0.5"/><path d="M.5 22 9 6l8.500 16zM9 10.500 6.600 15l1.600-.7 1 1.700 1.200-1.700 1.200.7z"/></g>',
    natal: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M12 6.500C9 6.800 5 6 4.500 1.200 8.500 1 11 3 12 6.500zM12 6.500c3 .3 7-.5 7.500-5.300C15.500 1 13 3 12 6.500z"/><path d="M1.500 7.500h8.700V12H1.500zM13.800 7.500h8.700V12h-8.700z"/><path d="M3 13.500h7.200v9H3zM13.800 13.500H21v9h-7.200z" opacity="0.55"/></g>',
    multi: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M2 23V9.500L1.500 1 7 4.300a11 11 0 0 1 10 0L22.500 1 22 9.500V23h-4.200V12a5.800 5.800 0 0 0-11.600 0v11z"/><path d="M7.700 23V12a4.300 4.300 0 0 1 8.600 0v11zM8.800 12.500l2.500 1.300-.5 1.200-1.800-.7zM15.200 12.500l-2.500 1.300.5 1.200 1.800-.7z" opacity="0.5"/></g>',
    planos: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M12 1 23 7 12 13 1 7zM8 6l3 3.500.8-.4-2.600-3.700zM11.500 4.500l3 3.500.8-.4-2.600-3.700z"/><path d="M1 11.500l3-1.600 8 4.300 8-4.300 3 1.600-11 6z" opacity="0.7"/><path d="M1 16.500l3-1.600 8 4.300 8-4.300 3 1.600-11 6z" opacity="0.4"/></g>',
    minas: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M6.500 2h11L23 9H1z" opacity="0.6"/><path d="M1 10.200h6.300L11 21.500zM23 10.200h-6.300L13 21.500zM8.700 10.200h6.600L12 21z"/></g>',
    visual: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M12 1.500C6 1.500 1.300 6.200 1.300 12S6 22.500 12 22.500c2 0 2.700-1.500 2-3-.8-1.900.4-3.400 2.400-3.400h2.400c2.300 0 3.900-1.600 3.900-4.100C22.700 5.900 17.900 1.500 12 1.500zM4.3 12.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0zM6.499999999999999 7.2a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0zM12 5.8a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0zM16.5 9.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0z"/></g>',
    config: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(0 12 12)"/><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(45 12 12)"/><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(90 12 12)"/><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(135 12 12)"/><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(180 12 12)"/><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(225 12 12)"/><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(270 12 12)"/><path d="M10 .8h4l.8 4.200H9.200z" transform="rotate(315 12 12)"/><path d="M12 3.800a8.200 8.200 0 1 0 0 16.400 8.200 8.200 0 0 0 0-16.400zM7.800 7.500l2.700 2.300h3l2.700-2.300v5.300L13.500 16.500h-3L7.800 12.800z"/></g>',
    stop: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M7.300 1h9.400L23 7.300v9.400L16.700 23H7.300L1 16.700V7.300zM7.500 7.500v9h9v-9z"/></g>',
    play: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M5 1.500 21.500 12 5 22.500 8 12z"/></g>',
    castelo: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M1.500 23V5l2.200-3.500L6 5v5h2V3.500h2V5h1V3.500h2V5h1V3.500h2V10h2V5l2.300-3.500L22.500 5v18H15v-4.500a3 3 0 0 0-6 0V23zM3.300 9v3h1.400V9zM19.300 9v3h1.400V9z"/></g>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    contas: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><g transform="translate(9.300 1) scale(.62)"><path d="M8.300.8l1.900 1.500h3.600l1.900-1.500.6 5.200a4.300 4.300 0 0 1-8.600 0zM3.500 22.500c0-6 3.300-9.800 8.500-9.800s8.500 3.800 8.500 9.800z" opacity="0.5"/></g><g transform="translate(-1.800 4) scale(.8)"><path d="M8.300.8l1.900 1.500h3.600l1.900-1.500.6 5.200a4.300 4.300 0 0 1-8.600 0zM3.500 22.500c0-6 3.300-9.800 8.500-9.800s8.500 3.800 8.500 9.800z"/></g></g>',
    dividir: '<g fill="currentColor" stroke="currentColor" stroke-width=".7" stroke-linejoin="round" fill-rule="evenodd"><path d="M1.5 2.7a1.2 1.2 0 0 1 1.2-1.2h7a1.2 1.2 0 0 1 1.2 1.2v7a1.2 1.2 0 0 1-1.2 1.2h-7a1.2 1.2 0 0 1-1.2-1.2zM2.8 4.7v4.700h6.800v-4.700z"/><path d="M13.1 2.7a1.2 1.2 0 0 1 1.2-1.2h7a1.2 1.2 0 0 1 1.2 1.2v7a1.2 1.2 0 0 1-1.2 1.2h-7a1.2 1.2 0 0 1-1.2-1.2zM14.4 4.7v4.700h6.800v-4.700z" opacity="0.6"/><path d="M1.5 14.299999999999999a1.2 1.2 0 0 1 1.2-1.2h7a1.2 1.2 0 0 1 1.2 1.2v7a1.2 1.2 0 0 1-1.2 1.2h-7a1.2 1.2 0 0 1-1.2-1.2zM2.8 16.3v4.700h6.800v-4.700z" opacity="0.6"/><path d="M13.1 14.299999999999999a1.2 1.2 0 0 1 1.2-1.2h7a1.2 1.2 0 0 1 1.2 1.2v7a1.2 1.2 0 0 1-1.2 1.2h-7a1.2 1.2 0 0 1-1.2-1.2zM14.4 16.3v4.700h6.800v-4.700z"/></g>',
    // conjunto Vanguarda: duas cores (texto + --ic2)
    piloto: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M11 5h2v3h-2ZM9.9 3.6a2.1 2.1 0 1 0 4.2 0a2.1 2.1 0 1 0 -4.2 0ZM1 12h2v5H1ZM21 12h2v5h-2Z"></path><path fill="currentColor" fill-rule="evenodd" d="M7 7.500h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3ZM6.999999999999999 12.8a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0ZM13.600000000000001 12.8a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0ZM8 17h8v1.700H8Z"></path></g>',
    contas: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M13.2 7.5a3.3 3.3 0 1 0 6.6 0a3.3 3.3 0 1 0 -6.6 0ZM16 12.500c4 0 6.500 2.300 6.500 6.500h-5.300c-.2-2.600-1.300-4.700-3.200-6.200Z"></path><path fill="currentColor" fill-rule="evenodd" d="M4.5 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0ZM1 21c0-4.800 2.800-7.500 7.500-7.500S16 16.200 16 21Z"></path></g>',
    ganhos: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M2 15h4.500v7H2ZM8.700 11.500h4.500V22H8.700ZM15.400 8h4.500v14h-4.500Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M2 10.500 9.500 5l3.500 1.800L18 3h-3V1h7v7h-2V4.600l-6.700 5L9.700 7.500 3.200 12.200Z"></path></g>',
    campo: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M1.500 1h2.200v22H1.500Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M4.700 2h9.800l-2.500 4.500 2.500 4.500H4.700Z"></path><path fill="currentColor" fill-rule="evenodd" d="M18 3.500a1.700 1.700 0 0 1 1 3V9h4v2.200h-3.200V19.500L18 23l-1.800-3.500V11.200H13V9h4V6.500a1.700 1.700 0 0 1 1-3Z"></path></g>',
    pvp: '<g stroke="none"><g transform="rotate(45 12 12)"><path style="fill:var(--ic2,#d8b25a)" d="M12-1 14 2.500V14.500h3.500v2.300h-4.200v3.600a1.900 1.900 0 1 1-2.600 0v-3.600H6.500v-2.300H10V2.500Z"></path></g><g transform="rotate(-45 12 12)"><path fill="currentColor" stroke="#111113" stroke-width="1" d="M12-1 14 2.500V14.500h3.500v2.300h-4.200v3.600a1.900 1.900 0 1 1-2.600 0v-3.600H6.500v-2.300H10V2.500Z"></path></g></g>',
    chefao: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M2 1c-.5 5 1 8 4.500 9l2-4C5.500 5.500 3.500 4 2 1ZM22 1c.5 5-1 8-4.500 9l-2-4c3-.5 5-2 6.500-5Z"></path><path fill="currentColor" fill-rule="evenodd" d="M12 5c4.700 0 7.500 3 7.500 7.200 0 2.600-1 4.300-3 5.300V21h-2v-2h-1.500v2h-2v-2H9.500v2h-2v-3.500c-2-1-3-2.700-3-5.300C4.500 8 7.300 5 12 5ZM7 11.500l1 3 3-.8ZM17 11.500l-1 3-3-.8ZM12 15.300l-1 1.900h2Z"></path></g>',
    gloria: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M.5 23 7.200 13.500 9.200 15.800 12.500 10.500 23.500 23Z"></path><path fill="#111113" opacity=".55" d="M12.500 10.500 15.900 14.400 14.200 16.200 12.500 14.700 10.900 16.200 9.900 14.700Z"></path><path fill="currentColor" d="M11.600.5H13.300V12H11.600Z"></path><path style="fill:var(--ic2,#d8b25a)" d="M13.300 1H22L19.500 4.200 22 7.400H13.300Z"></path></g>',
    multi: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M12 2.200 20 5v6.500c0 5-3.200 8.600-8 10.700-4.800-2.100-8-5.700-8-10.700V5Z"></path><g transform="rotate(135 12 12)"><path fill="currentColor" stroke="#111113" stroke-width="1.300" paint-order="stroke" d="M12-3 13.500-.4V17h3v2h-3.300v2.600a1.500 1.500 0 1 1-1.400 0V19H7.500v-2h3V-.4Z"></path></g><g transform="rotate(-135 12 12)"><path fill="currentColor" stroke="#111113" stroke-width="1.300" paint-order="stroke" d="M12-3 13.500-.4V17h3v2h-3.300v2.600a1.500 1.500 0 1 1-1.400 0V19H7.500v-2h3V-.4Z"></path></g></g>',
    ciclo: '<g fill="none" stroke-width="2.6"><path style="stroke:var(--ic2,#d8b25a)" d="M4 11a8 8 0 0 1 13.500-4.800L20 8.500M20 3v5.500h-5.500"></path><path stroke="currentColor" d="M20 13a8 8 0 0 1-13.500 4.800L4 15.500M4 21v-5.500h5.500"></path></g>',
    diarias: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M5.500 3.500H18.500A2.500 2.500 0 0 1 21 6V9H3V6A2.500 2.500 0 0 1 5.500 3.500Z"></path><path fill="currentColor" fill-rule="evenodd" d="M3 10.200H21V19.500A2.500 2.500 0 0 1 18.500 22H5.500A2.500 2.500 0 0 1 3 19.500ZM7.100 15.900 10.700 19.500 17 13.200 15.400 11.600 10.700 16.300 8.700 14.300Z"></path><path fill="currentColor" stroke="#111113" stroke-width="1.200" paint-order="stroke" d="M6.700 1.500h2.200v5H6.700ZM15.100 1.500h2.200v5H15.100Z"></path></g>',
    arredores: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M4.6 2.800 7.6 7.300H1.6ZM2.4000000000000004 8.200H6.800000000000001V15.500H2.4000000000000004ZM19.4 2.800 22.4 7.300H16.4ZM17.2 8.200H21.599999999999998V15.500H17.2Z"></path><path fill="currentColor" fill-rule="evenodd" d="M0 23.500 .7 20.200 2.300 18.900 3.300 17 5.600 16.600 7.600 15.600 10 16 14.200 15.700 16.500 16.500 19 16.200 20.600 17.800 22.300 18.600 23.200 20.900 24 23.500ZM3.600 20.300 5.100 19.500 5.900 20.600 4.500 21.300ZM18.700 18.600 20.200 18.300 20.500 19.500 19.100 19.700ZM18.900 21.400 20.700 21.100 20.900 22.200 19.300 22.400Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" stroke="#111113" stroke-width="1.100" stroke-linejoin="round" paint-order="stroke" d="M10.700 14.700H13.300C13.700 16.600 11.600 17.300 12 18.700 12.500 20.200 16 20.800 16.600 23.500H7C7.200 21.300 8.600 20.500 8.900 19 9.200 17.300 10.800 16.700 10.700 14.700Z"></path><path fill="currentColor" fill-rule="evenodd" stroke="#111113" stroke-width="1.100" stroke-linejoin="round" paint-order="stroke" d="M12 0 16.400 6H7.600ZM8.400 7H15.600V15H13.500V12.600A1.500 1.500 0 0 0 10.500 12.600V15H8.400ZM11.300 8.200V10H12.700V8.200Z"></path></g>',
    campanha: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M1 5.500 8 3v15.500L1 21ZM9.200 3 15 5.500V21l-5.800-2.500ZM16.200 5.500 18 4.800V13h2V4l3-1v15.500L16.200 21Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M19 0a4 4 0 0 1 4 4c0 2.600-4 7.500-4 7.500S15 6.600 15 4a4 4 0 0 1 4-4ZM19 2.600a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Z"></path></g>',
    fazenda: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M11 14C6 14 3 11 2.500 5.500 8 5.700 11 8.500 11 14ZM13 11c0-5.500 3-8.700 8.500-9C21.500 8 18.500 11 13 11Z"></path><path fill="currentColor" fill-rule="evenodd" d="M11 11h2v7h-2ZM1.500 23c.5-3.500 4-5.500 10.500-5.500S22 19.500 22.500 23Z"></path></g>',
    mina: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M2 6.500C6.500 1.500 14 1 19 4.500L17.300 6.300C14.500 5 12 4.900 9.700 5.600L20 20l-2 1.800L7.700 7.200C6 8.300 4.700 9.700 3.700 11.500Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M6.500 12.500 10 16l-1 6H4l-2.500-6ZM18.500 8.500 22.500 11l-1 4-2.300 1L16 11.500Z"></path></g>',
    planos: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M12 11 22 15.500 12 20 2 15.500ZM2 17.800l10 4.200 10-4.200v2L12 24 2 19.800Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M12 0 18 6.500h-3.700V12H9.700V6.500H6Z"></path></g>',
    minas: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M7 1h10l4 5-9 9-9-9ZM8 3 6 5.500h3L10.300 3ZM15 5.500h3L16 3h-2.300Z"></path><path fill="currentColor" fill-rule="evenodd" d="M5 13.200 12 20l7-6.800 4 2.300L12 23.500 1 15.500Z"></path></g>',
    natal: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M2 7.500h9V12H2ZM13 7.500h9V12h-9ZM3.500 13.500H11V23H3.500ZM13 13.500h7.500V23H13Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M12 6.500C8 6.500 5 5.500 5 3s4.500-3 7 1.500C14.500 0 19 .5 19 3s-3 3.500-7 3.500ZM11 7.500h2V23h-2Z"></path></g>',
    visual: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M12 1.500C6 1.500 1.300 6.200 1.300 12S6 22.500 12 22.500c2 0 2.700-1.500 2-3-.8-1.900.4-3.400 2.400-3.400h2.400c2.300 0 3.900-1.600 3.900-4.100C22.700 5.900 17.900 1.500 12 1.500ZM4.5 13a2 2 0 1 0 4 0a2 2 0 1 0 -4 0ZM6.5 7.5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0ZM12 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0ZM16.3 10a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M5 13a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0ZM7 7.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0ZM12.5 6a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0ZM16.8 10a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0Z"></path></g>',
    notas: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M4 1h11l5 5v7.200a6 6 0 0 0-8.300 7.800H4a1.500 1.500 0 0 1-1.500-1.500v-17A1.500 1.500 0 0 1 4 1ZM6 7h7v2H6ZM6 11h9v2H6ZM6 15h5v2H6Z"></path><path style="fill:var(--ic2,#d8b25a)" d="m17.500 14 1.300 2.700 2.900.4-2.100 2 .5 2.900-2.600-1.400-2.600 1.400.5-2.900-2.100-2 2.900-.4Z"></path></g>',
    config: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M10 1h4l.6 3 2.200.9L19.400 3.200l2.300 2.300-1.700 2.600.9 2.200 3 .6v4l-3 .6-.9 2.200 1.700 2.600-2.300 2.300-2.600-1.700-2.200.9L14 23h-4l-.6-3-2.200-.9-2.600 1.700-2.300-2.300L4 15.900l-.9-2.200-3-.6V9.100l3-.6L4 6.300 2.300 5.500 4.600 3.200 7.200 4.900 9.400 4ZM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M9.1 12a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0 -5.8 0Z"></path></g>',
    dividir: '<g stroke="none"><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M2 2h9v9H2Z"></path><path fill="currentColor" fill-rule="evenodd" d="M13 2h9v9h-9ZM2 13h9v9H2ZM13 13h9v9h-9Z"></path></g>',
    castelo: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M2 23V10h3v2h2v-2h2V8h1.500v2h3V8H15v2h2v2h2v-2h3v13h-7.500v-4a2.500 2.500 0 0 0-5 0v4Z"></path><path style="fill:var(--ic2,#d8b25a)" fill-rule="evenodd" d="M11.300 0H18l-1.800 2L18 4h-5.200v4h-1.500Z"></path></g>',
    stop: '<g stroke="none"><path fill="currentColor" fill-rule="evenodd" d="M7.300 1h9.400L23 7.300v9.400L16.700 23H7.300L1 16.700V7.300ZM8 8v8h8V8Z"></path></g>',
  };
  const svg = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

  // Seções (ordem do trilho) e automações
  const SECOES = [
    ['piloto', 'Piloto automático'], ['contas', 'Contas'], ['ganhos', 'Relatório de ganhos'], ['diarias', 'Diárias'], ['pvp', 'Arena e Coliseu'], ['campo', 'Campo de Batalha'], ['chefao', 'Chefão Global'], ['arredores', 'Arredores'],
    ['campanha', 'Campanha'], ['fazenda', 'Fazenda'], ['ciclo', 'Missão de Ciclo'], ['mina', 'Mina de Ametista'], ['multi', 'Multiplayer'], ['gloria', 'Caminho da Glória'], ['planos', 'Bot de Planos'], ['natal', 'Equipe de Natal'], ['minas', 'Minas dos planos'], ['visual', 'Visual'], ['config', 'Configurações'], ['notas', 'Patch Notes'],
  ];
  const GRUPOS_MENU = [['Geral', ['piloto', 'contas', 'ganhos']], ['Combate', ['campo', 'pvp', 'chefao', 'multi', 'gloria']], ['Recursos', ['diarias', 'ciclo', 'arredores', 'campanha', 'fazenda', 'mina', 'natal']], ['Planos', ['planos', 'minas']], ['Ajustes', ['visual', 'config', 'notas']]];
  // Patch Notes do launcher. A cada versão: acrescentar um bloco no começo. Tipos: novo, melhoria, corrigido.
  const NOTAS = [
    { v: '1.2.32', d: '31/12/2026', t: 'Bot de Planos sem ficar parado', i: [
      ['corrigido', 'O Bot de Planos passa por cima dos julgamentos em vez de lutar com todos, não espera mais 8 segundos depois de cada luta e não desiste do plano achando que o caminho está fechado.'],
      ['melhorado', 'A Equipe de Natal está desabilitada, porque o evento acabou.'],
      ['novo', 'Opção de 90 FPS, em teste. O normal continua 60.']] },
    { v: '1.2.31', d: '30/12/2026', t: 'Bot de Planos acha a torre mais rápido', i: [
      ['melhorado', 'Com "Atacar as torres dos pisos" ligado, o bot procura a torre primeiro em volta do portal. Só depois vai atrás da saída e das minas.'],
      ['corrigido', 'O bot podia ficar uns 12 minutos parado, tentando andar para o mesmo lugar. Agora ele sai do plano, entra de novo e continua.']] },
    { v: '1.2.30', d: '30/12/2026', t: 'Correção nas Diárias', i: [
      ['corrigido', 'As Diárias entravam no evento da guilda e saíam logo depois, o que podia fazer a conta perder a participação do dia. Agora elas não entram mais nele.']] },
    { v: '1.2.29', d: '30/12/2026', t: 'Arena e CB sem bot, FPS até 60', i: [
['melhoria', 'Arena, Coliseu e Campo de Batalha automáticos foram desabilitados, também no piloto automático. Continuam no menu, com o nome riscado. Dá para jogar normalmente, sem o bot.'],
      ['melhoria', 'O FPS máximo do jogo agora é 60.']] },
    { v: '1.2.28', d: '29/12/2026', t: 'Ciclo mais econômico', i: [
      ['melhoria', 'Missão de Ciclo: com o quartel cheio, dispensa os soldados mais fracos da reserva, só o necessário, para poder recrutar. Nunca mexe no tipo de tropa que está no exército.'],
      ['melhoria', 'Missão de Ciclo: sem gema solta ou encaixe livre, tira a gema de um equipamento vinculado da mochila e coloca a mesma de volta.'],
      ['melhoria', 'No celular, o quadro de progresso de títulos ficou menor, proporcional à tela.']] },
    { v: '1.2.27', d: '29/12/2026', t: 'Einherjars selvagens', i: [
      ['corrigido', 'A Missão de Ciclo agora reconhece os Einherjars selvagens da ilha, vai até eles e luta. Antes confundia eles com as plantas e ficava parada.']] },
    { v: '1.2.26', d: '29/12/2026', t: 'Monstros da Ilha dos Einherjars', i: [
      ['corrigido', 'A Missão de Ciclo parava na ilha sem atacar em "derrotar monstros". Agora ela procura o monstro que a missão pede, vai atrás dele quando ele anda e começa a luta. Se não conseguir lutar em cerca de 2 minutos, passa para o pagamento, se a caixinha dos diamantes estiver marcada.']] },
    { v: '1.2.25', d: '29/12/2026', t: 'Missão de Ciclo separada', i: [
      ['novo', 'A Missão de Ciclo também aparece em Recursos, com botão próprio, para fazer só ela sem ligar o piloto automático. As contas começam desmarcadas.'],
      ['novo', 'Caixinha própria para liberar até 500 diamantes vinculados por semana em cada conta, no piloto e em Recursos. Sem ela marcada, a Missão de Ciclo não gasta diamantes.']] },
    { v: '1.2.24', d: '29/12/2026', t: 'Missão de Ciclo', i: [
      ['novo', 'O piloto automático faz a Missão de Ciclo: pega, cumpre e entrega uma atrás da outra até as 200 da semana. Começa desmarcada. Ao marcar, gasta soldados (com o quartel cheio, dispensa os mais fracos da reserva), ouro e itens, e até 500 diamantes vinculados por semana em cada conta nas missões que ele não consegue fazer.'],
      ['corrigido', 'As missões de ciclo das diárias não usam mais os diamantes comuns quando os vinculados acabam.']] },
    { v: '1.2.23', d: '28/12/2026', t: 'Sala de espera', i: [
      ['novo', 'Progresso de títulos: na sala da Arena e do Coliseu e no Campo de Batalha, uma janelinha mostra quanto você já tem e quanto falta para o próximo título. Dá para arrastar, encolher e desligar em Visual.'],
      ['novo', 'Em Visual, dá para trocar o fundo da sala de espera da Arena e do Coliseu: 6 temas exclusivos (Trono de Brasas, Covil do Dragão, Torneio Medieval, Pato Gigante de Férias, Templo das Almas e Rua de Neon), 17 cenários, os dois fundos do jogo ou uma imagem sua.'],
      ['corrigido', 'O tema do castelo não faz mais o jogo carregar o fundo que não está em uso, o que economiza memória de vídeo.']] },
    { v: '1.2.22', d: '28/12/2026', t: 'Visual do castelo', i: [
      ['corrigido', 'Os temas do castelo não apareciam durante o Natal, porque o jogo troca o fundo nessa época. Agora o tema vale para o fundo que o jogo estiver usando.']] },
    { v: '1.2.21', d: '28/12/2026', t: 'Otimização', i: [
      ['novo', 'A economia de memória agora vale para todas as automações, e não só para a luta em equipe e o Campo de Batalha. Funciona com 3 contas ou mais no PC, ou 2 no celular.'],
      ['corrigido', 'No Evento de Natal com 4 contas, os desenhos ficavam em qualidade cheia e a memória de vídeo podia passar de 7 GB.'],
      ['corrigido', 'Se as contas recarregarem no meio de uma automação, elas já voltam no modo leve.']] },
    { v: '1.2.19', d: '28/12/2026', t: 'Mina de Ametista', i: [
      ['novo', 'O bot faz a mina completa: entra sozinho, junta 200 de minério, entrega e pega outro carrinho até fechar as 4 entregas.'],
      ['corrigido', 'O bot ficava parado em uma ametista que já não rendia. Agora coleta duas vezes em cada uma e vai para a próxima.'],
      ['corrigido', 'Depois da entrega, o bot podia travar na conversa e não pegar o carrinho seguinte.'],
      ['corrigido', 'O bot desistia da entrega quando o caminho era longo.'],
      ['corrigido', 'Se a conta sair da mina no meio do evento, o bot tenta voltar em vez de parar.']] },
  ];
  const AUTOMACOES = {
    mina: { titulo: 'Mina de Ametista', desc: 'Pode iniciar antes de abrir: espera, entra, pega o vagão, coleta até ter 200 minérios, entrega e repete até o limite do dia. Fica no piso em que entrar e não ataca outros jogadores.', modo: 'mina' },
    campo: { titulo: 'Campo de Batalha', desc: 'Pode iniciar antes do horário: espera abrir, entra, procura um inimigo que não esteja em luta, ataca com runa e habilidades, espera renascer quando morre e volta a caçar até o fim.', modo: 'campo' },
    fazenda: { titulo: 'Fazenda', desc: 'Tira os insetos, capina, cuida dos animais e colhe tudo o que estiver pronto. Se marcado abaixo, faz o mesmo nos amigos, rega e revive as plantas mortas.', modo: 'fazenda' },
    diarias: { titulo: 'Diárias completas', desc: 'Bar, arredores, campanha, recompensas, ciclos, labirinto, abismo, guilda, multiplayer, glória, 1 julgamento nos planos, fazenda e chefão — faz só o que estiver disponível.', modo: 'diarias' },
    pvp: { titulo: 'Arena / Coliseu automático', desc: 'Cria a sala, entra na fila, luta e repete. Na Arena, se as contas já estiverem juntas na mesma sala, lutam em equipe: as outras dão pronto e o dono inicia. O servidor decide Coliseu (09–11 · 21–23) ou Arena (11–13 · 19–21). Sem adversário, descansa 5 min e tenta de novo até o horário acabar.', modo: 'pvp' },
    chefao: { titulo: 'Chefão Global', desc: 'Pode iniciar antes do horário: espera abrir, entra na hora, luta no Auto (o jogo reentra sozinho a cada morte) e volta ao castelo quando o chefão fecha.', modo: 'chefao' },
    arredores: { titulo: 'Exploração dos Arredores', desc: 'Explora com arqueologia ou astrolábio (escolha abaixo) usando a busca automática do jogo, destrava o personagem quando prende e, no fim, caça os monstros do dia (5 normais, 3 elite, 1 chefão — completa até a meta). Volta ao castelo no fim.', modo: 'arredores' },
    campanha: { titulo: 'Campanha 10× (energia)', desc: 'Varre a campanha escolhida com toda a energia (20 por rodada) e acelera — de graça com contrato dos elfos, senão com vinculados.', modo: 'campanha' },
    natal: { titulo: 'Equipe de Natal (Caça aos Presentes)', desc: 'Funciona com 1 a 4 contas suas no launcher na mesma equipe (o resto pode ser gente de fora). O líder inicia quando o horário abre; em cada rodada, cada conta descobre a própria cor pelas outras contas do launcher ou por eliminação (1 de cada cor) e vai coletar o presente dela. Para depois de garantir o prêmio do dia.', modo: 'natal' },
    multi: { titulo: 'Multiplayer (Portal dos Heróis)', desc: 'Faz o mapa multiplayer escolhido abaixo do começo ao fim (monstros, portais, chefão final e baú) e repete até acabarem as entradas do dia ou chegar no número de vezes escolhido. Mapas novos que o jogo adicionar aparecem na lista sozinhos.', modo: 'multi' },
    gloria: { titulo: 'Caminho da Glória', desc: 'Faz só o Caminho da Glória nas contas marcadas: aceita pular os pisos já vencidos, quando o jogo oferece, e luta piso por piso até fechar o 15. Pega os prêmios grátis e não gasta diamantes. Ele também continua nas Diárias e no piloto automático.', modo: 'gloria' },
    ciclo: { titulo: 'Missão de Ciclo', desc: 'Faz só a Missão de Ciclo nas contas marcadas: pega, cumpre e entrega uma atrás da outra até as 200 da semana. As que não consegue fazer, conclui com diamantes vinculados. Não sai para outros eventos enquanto estiver rodando. Ela também continua no piloto automático.', modo: 'ciclo' },
    planos: { titulo: 'Bot de Planos', desc: 'Abre o plano do tipo escolhido abaixo, garante a mina do 1º piso (Elite, se marcado — senão exclui e abre outro), pega as chaves de ouro no transmissor secundário, sobe pelos pisos e ocupa a mina de cada olho. Coleta tesouros. Para quando a essência zera.', modo: 'planos' },
  };

  const css = `
  #lrp{--bg:rgba(10,10,8,.94);--bg2:rgba(255,255,255,.04);--ln:rgba(255,255,255,.08);--tx:#ece7dc;--mut:#9a958a;
    --ouro1:#e6c77a;--ouro2:#c89b3f;--red:#e11d2a;--ok:#4ade80;--azul:#7cc8ff;
    position:fixed;top:44px;left:0;width:0;bottom:0;z-index:2147483647;--gl:52px;font:13px/1.4 Inter,"Segoe UI",system-ui,sans-serif;color:var(--tx);pointer-events:none}
  #lrp *{box-sizing:border-box}
  html.moldura{--bar:#090907;--hairline:#4a3b08;--bg:#0c0c0a;--card:#161510;--card-border:#3a3115;--field:#100f0b;--field-border:#40371b;--surface:#211e13;--surface-border:#4a3f1c;--hover:#1f1b0f;--pressed:#332b12;--accent:#d8b25a;--accent-hover:#ecd08a;--accent-text:#141005}
  html.moldura [style*="color:#ff0000"]{color:#d8b25a !important}
  html.moldura [style*="background:#ff0000"]{background:#d8b25a !important}
  html.moldura [style*="background:#ff0000"] *{color:#141005 !important}
  html.moldura .lr-prim,html.moldura .lr-prim *,html.moldura .lr-bt.p,html.moldura .lr-bt.p *,html.moldura #lr-dialogo .db.a,html.moldura #lr-dialogo .db.a *{color:#141005 !important}
  html.moldura #lr-barra .ib .gema{fill:#d8b25a}
  html.moldura .lr-cartao:hover .aro,html.moldura .lr-campo.foco{box-shadow:inset 0 0 0 1px rgba(216,178,90,.7)}
  html.moldura .lr-mais:hover .tracejado rect{stroke:rgba(216,178,90,.7)}
  html.moldura img.lr-x[srcset*="logo.png"]{content:url(data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjE2MCIgaGVpZ2h0PSIxNjAiPjxwYXRoIGQ9Ik0zIDYgMzIgNjJWNTFMOS41IDEwWiIgZmlsbD0iIzhGNkEyNCIvPjxwYXRoIGQ9Ik05LjUgMTAgMzIgNTFWNDFMMTcuNSAxNFoiIGZpbGw9IiNGM0RCOUEiLz48cGF0aCBkPSJNNjEgNiAzMiA2MlY1MUw1NC41MDAgMTBaIiBmaWxsPSIjRDhCMjVBIi8+PHBhdGggZD0iTTU0LjUwMCAxMCAzMiA1MVY0MUw0Ni41MDAgMTRaIiBmaWxsPSIjOEY2QTI0Ii8+PHBhdGggZD0iTTMyIDIgMjUuNTAwIDE3IDMyIDM0WiIgZmlsbD0iI0YzREI5QSIvPjxwYXRoIGQ9Ik0zMiAyIDM4LjUwMCAxNyAzMiAzNFoiIGZpbGw9IiNEOEIyNUEiLz48L3N2Zz4=)}
  html.moldura #lr-barra>.lr-g>i{display:none}
  html.moldura #lr-barra>.cy-marca{font-size:0 !important;letter-spacing:0 !important;overflow:visible !important}
  html.moldura #lr-barra>.cy-marca *{display:none !important}
  html.moldura #lr-barra>.cy-marca::after{content:"VANGUARDA";position:fixed;left:84px;top:10px;font:400 16.5px/24px "Palatino Linotype",Palatino,"Noto Serif",Georgia,serif;letter-spacing:.5px;color:#f5f2ea}
  html.moldura #lr-barra>.lr-g::after{content:"VANGUARDA";position:absolute;left:86px;top:10px;font:800 16px/24px "Segoe UI",sans-serif;letter-spacing:3px;color:#d8b25a}
  html.cy-faixa #lr-conteudo{left:var(--cyrw,52px)}
  #lrp .rb.atu{margin-bottom:4px}
  #lrp.dock .leg{grid-column:2/-2}
  #lrp.dock .rb.atu{grid-column:-2/-1;grid-row:1;width:28px;height:28px;margin:0}
  #lrp .rb.atu.novo{background:var(--ouro1);color:#141005;animation:lrpulso 1.6s infinite}
  #lrp .rb.atu.indo svg{animation:cygira 1s linear infinite}
  @keyframes cygira{to{transform:rotate(360deg)}}
  #lrp .salvas{pointer-events:auto;position:fixed;width:290px;max-height:calc(100vh - 70px);display:flex;flex-direction:column;background:#12100a;border:1px solid rgba(216,178,90,.35);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.65);padding:8px;z-index:5}
  #lrp .salvas .tt{padding:6px 8px 8px;font-size:12px;font-weight:700;color:var(--ouro1)}
  #lrp .salvas .ls{overflow:auto;display:flex;flex-direction:column;gap:2px}
  #lrp .salvas button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;color:var(--tx);font:inherit;text-align:left;padding:7px 8px;border-radius:10px;cursor:pointer}
  #lrp .salvas button:hover,#lrp .salvas button:focus-visible{background:rgba(216,178,90,.13);outline:0}
  #lrp .salvas .av{flex:none;width:32px;height:32px}
  #lrp .salvas .nm{flex:1;min-width:0}
  #lrp .salvas .nm b,#lrp .salvas .nm small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #lrp .salvas .nm small{color:var(--mut);font-size:11.5px}
  #lrp .salvas .ab{flex:none;font-size:11px;font-weight:700;color:var(--ok)}
  #lrp .salvas .outra{margin-top:6px;border-top:1px solid var(--ln);border-radius:0 0 10px 10px;padding-top:11px;color:var(--ouro1);font-weight:600}
  #lrp .salvas .outra i{font-style:normal;width:32px;text-align:center;font-size:20px;line-height:1}
  html.cy-faixa.lr-lado #lr-conteudo{left:calc(244px + var(--cyrw,52px))}
  #lrp.some .rail{display:none}
  #lrp .leg{display:none}
  #lrp.dock .rail{border:0;background:none;backdrop-filter:none;padding:0 10px;display:grid;grid-template-columns:repeat(var(--cols),1fr);grid-auto-rows:var(--lin);gap:0;align-content:start;justify-items:center;align-items:center;overflow:visible}
  #lrp.dock .logo{width:24px;height:24px;margin:0;justify-self:start;grid-column:1/2;grid-row:1}
  #lrp.dock .logo img{width:24px !important;height:24px !important}
  #lrp.dock .leg{display:block;grid-column:2/-1;grid-row:1;justify-self:start;font-size:12px;font-weight:600;color:var(--ouro1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
  #lrp.dock .rb{width:calc(var(--lin) - 2px);height:calc(var(--lin) - 2px)}
  #lrp.dock .tip,#lrp.dock .esp{display:none}
  #lrp .rail{pointer-events:auto;position:fixed;left:0;top:44px;bottom:0;width:52px;overflow:visible;background:linear-gradient(180deg,#0b0b09,#14110a);border-right:1px solid var(--ln);
    display:flex;flex-direction:column;align-items:center;padding:8px 0;gap:4px;backdrop-filter:blur(10px)}
  #lrp .logo{width:38px;height:38px;border-radius:50%;background:none;display:grid;place-items:center;
    font-weight:800;font-size:13px;letter-spacing:.5px;color:#fff;margin-bottom:6px;box-shadow:0 4px 14px rgba(216,178,90,.4);cursor:pointer}
  #lrp .rb{position:relative;width:38px;height:38px;border-radius:10px;border:0;background:transparent;color:#e6be3c;display:grid;place-items:center;cursor:pointer;transition:.15s}
  #lrp .rb:hover{background:var(--bg2);color:#fff}
  #lrp .rb.sel{background:linear-gradient(135deg,var(--ouro1),var(--ouro2));color:#141005}
  #lrp .rb.run::after{content:"";position:absolute;top:6px;right:6px;width:7px;height:7px;border-radius:50%;background:var(--ok);box-shadow:0 0 8px var(--ok);animation:lrpulso 1.4s infinite}
  #lrp .rb .tip{position:absolute;left:46px;z-index:3;white-space:nowrap;background:#111;border:1px solid var(--ln);padding:4px 8px;border-radius:6px;font-size:12px;opacity:0;pointer-events:none;transition:.12s;color:#eee}
  #lrp .rb:hover .tip{opacity:1}
  #lrp .rb.on{color:var(--ouro1);background:rgba(216,178,90,.12)}
  #lrp .esp{flex:1}
  @keyframes lrpulso{50%{opacity:.35}}
  #lrp .gav{pointer-events:auto;position:fixed;left:var(--gl);top:44px;bottom:0;width:360px;background:var(--bg);backdrop-filter:blur(14px) saturate(1.2);border-right:1px solid var(--ln);
    display:flex;flex-direction:column;transform:translateX(0);transition:transform .22s ease,opacity .22s;order:-1}
  #lrp.fechado .gav{transform:translateX(-30px);overflow:hidden;opacity:0;pointer-events:none;width:0;border:0}
  #lrp .topo{padding:14px 16px 10px;border-bottom:1px solid var(--ln);display:flex;align-items:center;gap:10px}
  #lrp .topo h2{margin:0;font-size:15px;font-weight:700;flex:1;letter-spacing:.2px}
  #lrp .topo small{display:block;font-weight:500;color:var(--mut);font-size:11px;margin-top:1px}
  #lrp .x{border:0;background:var(--bg2);color:#bbb;width:28px;height:28px;border-radius:8px;cursor:pointer;display:grid;place-items:center}
  #lrp .corpo{flex:1;overflow:auto;padding:14px 16px 18px;display:flex;flex-direction:column;gap:12px}
  #lrp .corpo::-webkit-scrollbar{width:8px}#lrp .corpo::-webkit-scrollbar-thumb{background:rgba(255,255,255,.12);border-radius:8px}
  #lrp .card{background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.02));border:1px solid var(--ln);border-radius:14px;padding:14px}
  #lrp .card h3{margin:0 0 4px;font-size:14px}
  #lrp .card p{margin:0;color:var(--mut);font-size:12px}
  #lrp .btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:10px;padding:9px 14px;font:600 13px inherit;font-family:inherit;cursor:pointer;transition:.15s}
  #lrp .btn.pri{background:linear-gradient(135deg,var(--ouro1),var(--ouro2));color:#1d1306;box-shadow:0 6px 18px rgba(217,137,43,.25)}
  #lrp .btn.pri:hover{filter:brightness(1.08)}
  #lrp .btn.stop{background:rgba(225,29,42,.15);color:#ff8a8f;box-shadow:inset 0 0 0 1px rgba(225,29,42,.4)}
  #lrp .btn.sec{background:var(--bg2);color:var(--tx);box-shadow:inset 0 0 0 1px var(--ln)}
  #lrp .linha{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
  #lrp .contas{display:flex;flex-direction:column;gap:8px}
  #lrp .conta{display:grid;grid-template-columns:34px 1fr auto;gap:10px;align-items:center;padding:10px;border-radius:12px;background:var(--bg2);border:1px solid var(--ln)}
  #lrp .av{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:700;color:#1d1306;background:linear-gradient(135deg,var(--ouro1),var(--ouro2))}
  #lrp .conta b{display:block;font-size:13px}
  #lrp .conta span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;color:var(--mut);font-size:11.5px;overflow:hidden;max-width:210px}
  #lrp .badge{font:700 11px inherit;font-family:inherit;padding:4px 8px;border-radius:999px;background:rgba(74,222,128,.12);color:var(--ok);white-space:nowrap}
  #lrp .rot{font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:var(--mut);margin:4px 2px -4px}
  #lrp .chips{display:flex;gap:6px;flex-wrap:wrap}
  #lrp .chip{padding:5px 10px;border-radius:999px;background:var(--bg2);border:1px solid var(--ln);font-size:12px}
  #lrp .chip.el{color:var(--azul);border-color:rgba(124,200,255,.35)}
  #lrp .mina{display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:var(--bg2)}
  #lrp .mina i{font-style:normal;font-size:16px}
  #lrp .mina .el{color:var(--azul)}
  #lrp .barra{height:4px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:4px}
  #lrp .barra>div{height:100%;background:linear-gradient(90deg,var(--ouro2),var(--ouro1))}
  #lrp .mina small{color:var(--mut);font-size:11px}
  #lrp .campo{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--ln)}
  #lrp .campo:last-child{border:0}
  #lrp s{text-decoration:line-through;text-decoration-color:#e5484d;text-decoration-thickness:2px;color:var(--mut)}#lrp .desl{display:inline-block;margin:0 0 6px;padding:2px 8px;border-radius:6px;background:rgba(229,72,77,.16);color:#ff9a9d;font-size:12px;font-weight:700}
  #lrp .rb.off svg{opacity:.45}#lrp .rb.off .tip{text-decoration:line-through;text-decoration-color:#e5484d;text-decoration-thickness:2px;color:var(--mut)}#lrp .rb.off::after{content:"";position:absolute;top:50%;right:8px;width:8px;height:8px;margin-top:-4px;border-radius:50%;background:#e5484d}
  #lrp select{background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;max-width:190px;font-family:inherit}
  #lrp .sw{position:relative;width:38px;height:22px;flex:none}
  #lrp .sw input{opacity:0;width:0;height:0}
  #lrp .sw span{position:absolute;inset:0;border-radius:22px;background:rgba(255,255,255,.12);transition:.15s;cursor:pointer}
  #lrp .sw span::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#ddd;transition:.15s}
  #lrp .sw input:checked+span{background:linear-gradient(135deg,var(--ouro1),var(--ouro2))}
  #lrp .sw input:checked+span::after{transform:translateX(16px);background:#fff}
  #lrp .grade{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  #lrp .img{border-radius:10px;overflow:hidden;background:#0b0c10;border:1px solid var(--ln);cursor:pointer;position:relative;aspect-ratio:1}
  #lrp .img img{width:100%;height:100%;object-fit:cover;display:block}
  #lrp .img small{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.65);font-size:10px;padding:2px 4px;color:#ddd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #lrp .img.ativo{box-shadow:0 0 0 2px var(--ouro1)}
  #lrp .vazio{color:var(--mut);font-size:12px;text-align:center;padding:14px}
  #lrp .toast{position:fixed;right:18px;bottom:18px;background:#16120c;border:1px solid rgba(216,178,90,.4);color:var(--tx);padding:10px 14px;border-radius:12px;
    box-shadow:0 10px 30px rgba(0,0,0,.5);font-size:13px;pointer-events:none;opacity:0;transform:translateY(8px);transition:.2s}
  #lrp .toast.on{opacity:1;transform:none}

  /* visual Vanguarda: preto e dourado */
  html.moldura{--bar:#111113;--hairline:#312e27;--bg:#0a0a0b;--card:#111113;--card-border:#312e27;--field:#0a0a0b;--field-border:#3c372c;--surface:#1a1a1d;--surface-border:#4a4028;--hover:#1f1e1c;--pressed:#2b2413;--accent-text:#17120a}
  html.moldura #lr-barra>.lr-g::after{font:400 16.5px/24px "Palatino Linotype",Palatino,Georgia,serif;letter-spacing:.5px;color:#f5f2ea;left:84px}
  #lrp{--bg:#0a0a0b;--bg2:#1a1a1d;--ln:#312e27;--tx:#f5f2ea;--mut:#b3ada1;--ouro1:#d8b25a;--ouro2:#d8b25a;--ic2:#d8b25a}
  #lrp .rail{background:#111113;backdrop-filter:none;padding:8px 6px;gap:1px}
  #lrp .rb{color:#f5f2ea;border-radius:6px;min-height:24px;flex-shrink:1}
  #lrp .rb svg,#lrp .mn svg{flex:none;display:block}
  #lrp .rb:hover{background:#1f1e1c}
  #lrp .rb.sel{background:#2b2413;color:#f3db9a;--ic2:#f3db9a}
  #lrp .rb.on{background:#2b2413;color:#f3db9a}

  #lrp .rb .tip{background:#1a1a1d;color:#f5f2ea;font-family:"Segoe UI",system-ui,sans-serif}
  #lrp .logo{border-radius:0;box-shadow:none;background:none}
  #lrp:not(.dock) .logo{display:none}
  #lrp .gr{display:none}
  #lrp .mn{flex:none;display:flex;align-items:center;justify-content:center;gap:10px;width:38px;height:32px;margin-bottom:6px;border:1px solid #312e27;border-radius:6px;background:transparent;color:#f3db9a;font:600 13.5px "Segoe UI",system-ui,sans-serif;white-space:nowrap;cursor:pointer}
  #lrp .mn:hover{background:#1f1e1c}
  #lrp .mn span{display:none}
  #lrp:not(.nomes) .mn svg{transform:rotate(180deg)}
  #lrp .mn:focus-visible,#lrp .rb:focus-visible,#lrp .btn:focus-visible,#lrp .x:focus-visible{outline:2px solid #d8b25a;outline-offset:1px}
  #lrp .acoes{display:flex;flex-direction:column;gap:4px;flex:none}
  #lrp .acoes .rb{background:#1a1a1d;height:32px}
  #lrp .acoes .rb:hover{background:#262522}
  #lrp .acoes .rb.on{background:#2b2413}
  #lrp:not(.dock) .acoes .rb[data-acao="parar"]{background:#351a18;color:#ffb8ae !important}
  #lrp.nomes .rail{align-items:stretch;padding:8px 8px 10px;overflow:hidden auto;scrollbar-width:none}
  #lrp.nomes .rail::-webkit-scrollbar{display:none}
  #lrp.nomes .gr{display:block;flex:none;padding:8px 10px 2px;font-size:12px;font-weight:600;color:#b3ada1}
  #lrp.nomes .mn{width:auto;justify-content:flex-start;padding:0 10px;margin-bottom:0}
  #lrp.nomes .mn span{display:inline}
  #lrp.nomes .rail>.rb{width:auto;height:30px;min-height:26px;display:flex;align-items:center;gap:11px;padding:0 9px;text-align:left}
  #lrp.nomes .rail>.rb .tip{position:static;opacity:1;background:none;border:0;padding:0;font-size:14px;font-weight:500;color:inherit}
  #lrp.nomes .acoes{flex-direction:row;gap:6px;padding-top:8px}
  #lrp.nomes .acoes .rb{flex:1;width:auto;height:38px}
  #lrp.nomes .acoes .tip{left:auto;right:0;top:-32px}
  #lrp.nomes .acoes .rb:first-child .tip{right:auto;left:0}
  @media (max-height:790px){#lrp.nomes .gr{height:7px;padding:0;overflow:hidden;color:transparent}}
  #lrp.nomes .acoes{position:sticky;bottom:-10px;background:#111113;padding-bottom:10px;margin-bottom:-10px}
  @media (max-height:792px){
    #lrp:not(.dock) .rail{padding-top:6px;padding-bottom:6px}
    #lrp:not(.dock) .mn{height:28px;margin-bottom:2px}
    #lrp:not(.dock):not(.nomes) .rb{min-height:21px}
    #lrp:not(.dock):not(.nomes) .acoes{gap:2px}
    #lrp:not(.dock):not(.nomes) .acoes .rb{height:26px}
    #lrp:not(.dock) .rb.atu{margin:0}
    #lrp.nomes .rail>.rb{height:25px;min-height:23px}
    #lrp.nomes .gr{height:4px}
    #lrp.nomes .acoes{padding-top:4px}
    #lrp.nomes .acoes .rb{height:32px}
  }
  #lrp.dock .mn,#lrp.dock .gr,#lrp.celular .mn{display:none}
  #lrp.dock .acoes{display:contents}
  #lrp.dock .acoes .rb{background:none;height:calc(var(--lin) - 2px)}
  #lrp .gav{background:#0a0a0b;backdrop-filter:none}
  #lrp .rb.fora{display:none !important}
  #lrp .cur{display:none}
  #lrp:not(.dock) .rb.atu.novo{order:-1;margin-bottom:4px}
  #lrp:not(.dock) .mn{order:-3}
  #lrp:not(.dock) .rb.cheia{order:-2}
  #lrp:not(.dock):not(.nomes) .gr{display:block;flex:none;width:24px;height:1px;margin:4px 0;background:#4a4028;overflow:hidden;color:transparent;font-size:0}
  #lrp:not(.dock) .acoes .rb[data-acao="parar"]{margin-top:10px}
  #lrp:not(.dock) .acoes .rb.certeza{background:#c8382c;color:#fff !important}
  #lrp:not(.dock) .acoes .rb.certeza .tip{opacity:1}
  #lrp.nomes .acoes{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  #lrp.nomes .acoes .rb{width:auto;height:32px;display:flex;align-items:center;justify-content:center;gap:8px;min-width:0;padding:0 6px}
  #lrp.nomes .acoes .rb svg{width:18px;height:18px}
  #lrp.nomes .acoes .cur{display:inline;font:500 13px "Segoe UI",system-ui,sans-serif;white-space:nowrap}
  #lrp.nomes .acoes .rb[data-acao="parar"]{grid-column:1/-1;margin-top:4px}
  #lrp.nomes .acoes .rb[data-acao="parar"] .tip{display:none}
  @media (max-height:890px){#lrp.nomes .gr{height:7px;padding:0;overflow:hidden;color:transparent}}
  @media (max-height:792px){
    #lrp:not(.dock):not(.nomes) .gr{margin:2px 0}
    #lrp:not(.dock) .acoes .rb[data-acao="parar"]{margin-top:5px}
    #lrp.nomes .gr{height:4px}
    #lrp.nomes .acoes{gap:4px}
    #lrp.nomes .acoes .rb{height:26px}
    #lrp.nomes .acoes .rb[data-acao="parar"]{margin-top:2px}
  }
  @media (max-height:600px){#lrp:not(.dock):not(.nomes) .gr{display:none}}
  @media (max-height:690px){
    #lrp.nomes .rail>.rb{height:22px;min-height:21px}
    #lrp:not(.dock):not(.nomes) .rail>.rb{min-height:19px}
    #lrp:not(.dock):not(.nomes) .rail>.rb svg{width:18px;height:18px}
  }
  @media (max-height:620px){
    #lrp:not(.dock):not(.nomes) .rail{overflow:hidden auto;scrollbar-width:none}
    #lrp:not(.dock):not(.nomes) .acoes{position:sticky;bottom:-6px;background:#111113;padding:4px 0 6px;margin-bottom:-6px}
  }
  #lrp .aviso{display:block;color:var(--mut);font-size:12px;line-height:1.4;margin:-2px 0 8px}
  #lrp .aviso.gasta{color:#e8b46a}
  #lrp .campo.empilha{flex-direction:column;align-items:stretch}
  #lrp .campo.empilha select{max-width:none;width:100%}
  #lrp .parte{padding-top:0;padding-bottom:0}
  #lrp .parte summary{cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;min-height:46px;font-size:14px;font-weight:600;color:#f5f2ea}
  #lrp .parte summary::-webkit-details-marker{display:none}
  #lrp .parte summary::after{content:"";width:7px;height:7px;margin-right:5px;border:solid #d8b25a;border-width:0 2px 2px 0;transform:rotate(45deg);transition:transform .15s}
  #lrp .parte[open] summary::after{transform:rotate(-135deg)}
  #lrp .parte[open]{padding-bottom:10px}
  #lrp .parte summary:focus-visible{outline:2px solid #d8b25a;outline-offset:2px}
  #lrp .topo{padding:18px 20px 14px}
  #lrp .topo h2{font:400 21px/1.2 "Palatino Linotype",Palatino,Georgia,serif;letter-spacing:0}
  #lrp .topo small{font-size:12px}
  #lrp .x{color:#f5f2ea;width:32px;height:32px;border-radius:6px}
  #lrp .corpo{padding:16px 18px 20px}
  #lrp .card{background:#111113;border-radius:8px}
  #lrp .card p{font-size:13px;line-height:1.5}
  #lrp .btn{border-radius:6px;min-height:38px;font-weight:600}
  #lrp .btn.pri{background:#d8b25a;color:#17120a;box-shadow:none}
  #lrp .btn.stop{background:#351a18;color:#ffc9c1;box-shadow:none}
  #lrp .rot{text-transform:none;letter-spacing:0;font-size:13px;font-weight:600;color:#f5f2ea}
  #lrp .conta,#lrp .mina,#lrp .chip{background:#1a1a1d}
  #lrp .conta{border-radius:8px}
  #lrp .chip{border-radius:6px;padding:6px 10px}
  #lrp .av{background:#2b2413;color:#f3db9a;border-radius:6px}
  #lrp select,#lrp input[data-c]:not([type=checkbox]){background:#1a1a1d;color:#f5f2ea}
  #lrp .sw input:checked+span{background:#d8b25a}
  #lrp .sw input:checked+span::after{background:#0a0a0b}
  #lrp .sw span{background:#4a4740}
  #lrp .sw input:focus-visible+span{outline:2px solid #f3db9a;outline-offset:2px}
  #lrp .salvas{background:#111113;border-color:#4a4028;border-radius:8px}
  #lrp .toast{background:#1a1a1d;border-color:#4a4028;border-radius:8px}
  #lrp .rb.naolida::after{content:"";position:absolute;top:50%;right:10px;width:8px;height:8px;margin-top:-4px;border-radius:50%;background:#d8b25a}
  #lrp:not(.nomes) .rb.naolida::after{top:4px;right:4px;margin:0}
  #lrp .nota{padding:14px}
  #lrp .nota .cab{display:flex;align-items:baseline;gap:8px;font-size:14px;font-weight:600;color:#f5f2ea}
  #lrp .nota .cab small{margin-left:auto;font-size:12px;font-weight:400;color:var(--mut)}
  #lrp .nota .uso{font-size:12px;font-weight:600;color:#d8b25a}
  #lrp .nota ul{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:10px}
  #lrp .nota li{font-size:13px;line-height:1.5;color:#d9d4c9}
  #lrp .nota li b{display:block;font-size:12px;font-weight:600;color:#d8b25a}
  #lrp .nota li.corrigido b{color:#8fd19e}
  #lrp .nota li.melhoria b{color:#a9c4e6}
  html.lrcheia #lr-barra,html.lrcheia #lr-lado,html.lrcheia #lr-veu,html.lrcheia #lr-dica,html.lrcheia #lrp .rail,html.lrcheia #lrp .gav{display:none !important}
  html.lrcheia #lr-conteudo{inset:0 !important;width:auto !important;height:auto !important}
  #lrp-volta{display:none;position:fixed;z-index:2147483000;width:44px;height:44px;padding:0;border:1px solid #d8b25a;border-radius:10px;background:#111113;color:#f3db9a;opacity:.5;cursor:pointer;touch-action:none;place-items:center}
  html.lrcheia #lrp-volta{display:grid}
  #lrp-volta:hover,#lrp-volta:focus-visible,#lrp-volta.novo{opacity:1}
  #lrp-volta:focus-visible{outline:2px solid #f3db9a;outline-offset:2px}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const infoAtu0 = () => { try { const a = APP && APP.atualizacao && APP.atualizacao(); return a && a.repo ? a : null; } catch (_) { return null; } };
  const el = document.createElement('div'); el.id = 'lrp'; el.className = 'fechado';
  el.innerHTML = `
    <div class="gav"><div class="topo"><div style="flex:1"><h2 class="tit"></h2><small class="sub"></small></div><button class="x" title="Fechar (F2)">${svg('close', 16)}</button></div><div class="corpo"></div></div>
    <div class="rail">
      <button class="mn" data-acao="menu"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 4 12l7 7M20 5l-7 7 7 7"/></svg><span>Esconder menu</span></button>
      <button class="rb cheia" data-acao="cheia"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="var(--ic2)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6"/><rect x="8" y="9" width="8" height="6" rx="1" fill="currentColor" stroke="none"/></svg><span class="tip">Tela cheia</span></button>
      <div class="leg">Vanguarda Launcher</div>
      <div class="logo" title="Vanguarda Launcher"><img src="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjE2MCIgaGVpZ2h0PSIxNjAiPjxwYXRoIGQ9Ik0zIDYgMzIgNjJWNTFMOS41IDEwWiIgZmlsbD0iIzhGNkEyNCIvPjxwYXRoIGQ9Ik05LjUgMTAgMzIgNTFWNDFMMTcuNSAxNFoiIGZpbGw9IiNGM0RCOUEiLz48cGF0aCBkPSJNNjEgNiAzMiA2MlY1MUw1NC41MDAgMTBaIiBmaWxsPSIjRDhCMjVBIi8+PHBhdGggZD0iTTU0LjUwMCAxMCAzMiA1MVY0MUw0Ni41MDAgMTRaIiBmaWxsPSIjOEY2QTI0Ii8+PHBhdGggZD0iTTMyIDIgMjUuNTAwIDE3IDMyIDM0WiIgZmlsbD0iI0YzREI5QSIvPjxwYXRoIGQ9Ik0zMiAyIDM4LjUwMCAxNyAzMiAzNFoiIGZpbGw9IiNEOEIyNUEiLz48L3N2Zz4=" alt="LR" style="width:38px;height:38px;display:block"></div>
      ${GRUPOS_MENU.map(([g, l]) => `<div class="gr">${g}</div>` + l.map(k => `<button class="rb${DESLIGADAS.has(k) ? ' off' : ''}" data-s="${k}">${svg(k, 22)}<span class="tip">${(SECOES.find(s => s[0] === k) || [k, k])[1]}</span></button>`).join('')).join('')}
      ${infoAtu0() ? `<button class="rb atu" data-acao="atualizar">${svg('atualizar', 20)}<span class="tip">Atualizar o launcher</span></button>` : ''}
      <div class="esp"></div>
      <div class="acoes"><button class="rb" data-acao="dividir">${svg('dividir', 22)}<span class="tip">Todas as contas em janelinhas (F3)</span><span class="cur">Dividir</span></button>
      <button class="rb" data-acao="castelo">${svg('castelo', 22)}<span class="tip">Todas ao castelo</span><span class="cur">Castelo</span></button>
      <button class="rb" data-acao="parar" style="color:#ff8a8f">${svg('stop', 22)}<span class="tip">Parar tudo</span><span class="cur">Parar tudo</span></button></div>
    </div>
    <div class="toast"></div>`;
  document.body.appendChild(el);
  setTimeout(() => dispatchEvent(new Event('resize')), 300);   // a moldura recalcula o tamanho das abas
  let secao = 'piloto';
  const $ = s => el.querySelector(s);
  const corpo = $('.corpo');

  function toast(msg) { const t = $('.toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 3500); }
  function abrir(s) { secao = s; el.classList.remove('fechado'); renderizar(); if (s === 'minas') atualizarMinas(); if (s === 'visual') listarImagens(); }
  // com algo rodando, o primeiro clique só pergunta; o segundo (em até 5 s) para tudo
  let certezaParar = 0;
  function pararComConfirmacao(b) {
    const textos = s => b.querySelectorAll('.tip,.cur').forEach(x => { x.textContent = s; });
    const soltar = () => { clearTimeout(certezaParar); certezaParar = 0; b.classList.remove('certeza'); textos('Parar tudo'); };
    if (certezaParar || !(porConta.size || cfg.pilotoLigado)) { soltar(); parar(); toast('Tudo parado.'); return; }
    b.classList.add('certeza'); textos('Clique de novo'); toast('Isso para todas as contas e o piloto. Clique de novo para confirmar.');
    certezaParar = setTimeout(soltar, 5000);
  }
  function alternar() { el.classList.toggle('fechado'); if (!el.classList.contains('fechado')) renderizar(); }

  el.querySelector('.rail').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.acao === 'menu') { trocarMenu(); return; }
    if (b.dataset.acao === 'cheia') { telaCheia(true); return; }
    if (b.dataset.acao === 'parar') { pararComConfirmacao(b); return; }
    if (b.dataset.acao === 'atualizar') { atualizarLauncher(); return; }
    if (b.dataset.acao === 'recarregarAtu') { if (modosRodando().length && !confirm('Recarregar agora para usar o painel novo? As automações rodando vão parar.')) return; APP && APP.recarregar && APP.recarregar(); return; }
    if (b.dataset.acao === 'baixarLauncher') { APP && APP.baixarLauncher && APP.baixarLauncher(); return; }
    if (b.dataset.acao === 'dividir') { alternarGrade(); return; }
    if (b.dataset.acao === 'castelo') { castelo(); toast('Mandando todas as contas para o castelo…'); return; }
    if (b.dataset.s) { if (!el.classList.contains('fechado') && secao === b.dataset.s) alternar(); else abrir(b.dataset.s); }
  });
  $('.logo').onclick = alternar;
  // encaixa os ícones no menu esquerdo; sem menu ou sem espaço, viram uma faixa fina à esquerda
  const trilho = $('.rail'); let encaixe = '';
  const LARG_NOMES = 212, LARG_ICONES = 52;
  // durante a luta o menu vira só ícones; volta 20 s depois da última luta, para não ficar abrindo e fechando entre uma luta e outra
  let ultLuta = 0, abriuNaLuta = false;
  function emLutaNaTela() {
    for (const f of document.querySelectorAll('iframe')) { if (!f.offsetWidth) continue; const j = jogoSync(f); try { if (j && cena(j) === 'batalha') return true; } catch (_) {} }
    return false;
  }
  const NO_CELULAR = !!(APP && /Android/.test(APP.versao || ''));   // tela pequena: sempre só ícones
  function menuComNomes() {
    if (NO_CELULAR) return false;
    if (cfg.menuNomes === false) return false;
    if (cfg.menuSomeLuta === false) return true;
    if (emLutaNaTela()) ultLuta = Date.now();
    if (Date.now() - ultLuta >= 20e3) { abriuNaLuta = false; return true; }
    return abriuNaLuta;   // a pessoa abriu de propósito no meio da luta
  }
  // a Equipe de Natal só aparece em dezembro e janeiro, ou se o evento estiver aberto ou rodando
  function natalNaEpoca() {
    if (cfg.natalSempre || rodandoModo('natal')) return true;
    const mes = new Date().getMonth(); if (mes === 11 || mes === 0) return true;
    return contasAbertas().some(c => { try { const m = c.jogo.equipeNatal; return !!m && (!!m.ativa || !!((m.estado || {}).horario || {}).aberto); } catch (_) { return false; } });
  }
  function trocarMenu() {
    if (el.classList.contains('nomes')) { cfg.menuNomes = false; abriuNaLuta = false; el.classList.add('fechado'); }
    else { cfg.menuNomes = true; abriuNaLuta = true; }
    salvarCfg(); encaixar();
  }
  function encaixar() {
    { const b = trilho.querySelector('[data-s="natal"]'); if (b) b.classList.toggle('fora', !natalNaEpoca()); }
    const lado = document.getElementById('lr-lado'), aberto = !!lado && !lado.hidden && lado.offsetWidth > 0, fixo = document.documentElement.classList.contains('lr-lado');
    const idi = aberto && lado.querySelector('[data-n="idioma"]'), site = aberto && lado.querySelector('[data-n="site"]');
    let m = null;
    if (idi && site) {
      const topo = Math.round(idi.getBoundingClientRect().bottom) + 8, alt = Math.round(site.getBoundingClientRect().top) - 12 - topo, n = trilho.querySelectorAll('.rb:not(.atu):not(.fora)').length;
      for (const cols of [5, 6, 7, 8]) { const linhas = Math.ceil(n / cols) + 1, lin = Math.min(40, Math.floor(alt / linhas), Math.floor(223 / cols)); if (lin >= 27 && (!m || lin > m.lin)) m = { cols, lin, topo, alt }; }
    }
    const larg = lado ? lado.offsetWidth : 0, nm = !m && menuComNomes(), rw = nm ? LARG_NOMES : LARG_ICONES, chave = JSON.stringify([m, aberto, fixo, larg, nm]); if (chave === encaixe) return; encaixe = chave;
    el.classList.toggle('nomes', nm); el.classList.toggle('celular', NO_CELULAR); { const b = $('.mn'); b.title = nm ? 'Esconder os nomes do menu' : 'Mostrar os nomes do menu'; b.setAttribute('aria-label', b.title); }
    document.documentElement.style.setProperty('--cyrw', rw + 'px');
    el.classList.toggle('dock', !!m); el.classList.toggle('some', !m && aberto && !fixo); document.documentElement.classList.toggle('cy-faixa', !m && !(aberto && !fixo));
    const x = !m && aberto && fixo ? larg : 0;
    trilho.style.cssText = m ? `left:0;top:${m.topo}px;bottom:auto;width:${larg - 1}px;height:${m.alt}px;--cols:${m.cols};--lin:${m.lin}px` : `left:${x}px;width:${rw}px`;
    el.style.setProperty('--gl', (m ? larg : x + rw) + 'px');
    setTimeout(() => dispatchEvent(new Event('resize')), 60);
  }
  encaixar(); setInterval(encaixar, 400); addEventListener('resize', encaixar);
  { const lado = document.getElementById('lr-lado'); if (lado) { new MutationObserver(encaixar).observe(lado, { attributes: true, childList: true }); lado.addEventListener('scroll', encaixar); } }
  // brilhos e contornos vermelhos que a página escreve direto no elemento
  const marcarNome = () => { const b = document.getElementById('lr-barra'); if (b) for (const e of b.children) if (!e.classList.contains('lr-g') && !e.classList.contains('cy-marca') && !e.dataset.b && e.textContent.trim() === 'LEGEND REMAKE') e.classList.add('cy-marca'); };
  { const b = document.getElementById('lr-barra'); if (b) { marcarNome(); new MutationObserver(marcarNome).observe(b, { childList: true }); } }
  const amarelar = () => { for (const e of document.querySelectorAll('#lr-conteudo [style*="255,0,0,"], #lr-conteudo [style*="255, 0, 0,"]')) e.setAttribute('style', e.getAttribute('style').replace(/255, ?0, ?0,/g, '216,178,90,')); };
  { const alvo = document.getElementById('lr-conteudo'); if (alvo) { amarelar(); new MutationObserver(amarelar).observe(alvo, { childList: true, subtree: true }); } }
  // Tela cheia: some tudo e fica só o jogo, com um botãozinho que traz o menu de volta e pode ser arrastado.
  const volta = document.createElement('button'); volta.id = 'lrp-volta'; volta.title = 'Mostrar o menu (arraste para mudar de lugar)'; volta.setAttribute('aria-label', 'Sair da tela cheia e mostrar o menu');
  volta.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h6V3M21 9h-6V3M3 15h6v6M21 15h-6v6"/></svg>';
  document.body.appendChild(volta);
  const emCheia = () => document.documentElement.classList.contains('lrcheia');
  function porVolta(x, y) {   // guarda em fração da tela, para valer em qualquer tamanho
    const w = innerWidth - 44, h = innerHeight - 44;
    x = Math.min(w, Math.max(0, x)); y = Math.min(h, Math.max(0, y)); volta.style.left = x + 'px'; volta.style.top = y + 'px';
    return [w > 0 ? x / w : 0, h > 0 ? y / h : 0];
  }
  const lugarVolta = () => { const p = Array.isArray(cfg.voltaPos) ? cfg.voltaPos : [0, 0.5]; porVolta(p[0] * (innerWidth - 44), p[1] * (innerHeight - 44)); };
  let cheiaNativa = false;
  async function telaCheia(on) {
    if (on === emCheia()) return;
    document.documentElement.classList.toggle('lrcheia', on); el.classList.add('fechado');
    if (on) { lugarVolta(); volta.classList.add('novo'); setTimeout(() => volta.classList.remove('novo'), 4000); toast('Tela cheia. O botãozinho dourado traz o menu de volta.'); }
    encaixar(); setTimeout(avisarTamanho, 80); setTimeout(avisarTamanho, 600);
    if (NO_CELULAR) return;   // no aplicativo do celular as barras do Android já ficam escondidas
    try {
      if (on && !document.fullscreenElement) { await document.documentElement.requestFullscreen(); cheiaNativa = true; if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape']).catch(() => {}); }   // Esc continua sendo do jogo
      else if (!on && cheiaNativa) { cheiaNativa = false; if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock(); if (document.fullscreenElement) await document.exitFullscreen(); }
    } catch (_) {}
  }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && cheiaNativa) { cheiaNativa = false; telaCheia(false); } });
  addEventListener('resize', () => { if (emCheia()) lugarVolta(); });
  {
    let pega = null, arrastou = false;
    volta.addEventListener('pointerdown', e => { const b = volta.getBoundingClientRect(); pega = { x: e.clientX, y: e.clientY, dx: e.clientX - b.left, dy: e.clientY - b.top }; arrastou = false; try { volta.setPointerCapture(e.pointerId); } catch (_) {} });
    volta.addEventListener('pointermove', e => { if (!pega) return; if (!arrastou && Math.hypot(e.clientX - pega.x, e.clientY - pega.y) < 8) return; arrastou = true; cfg.voltaPos = porVolta(e.clientX - pega.dx, e.clientY - pega.dy); });
    const solta = () => { if (pega && arrastou) salvarCfg(); pega = null; };
    volta.addEventListener('pointerup', solta); volta.addEventListener('pointercancel', solta);
    volta.addEventListener('click', () => { if (arrastou) { arrastou = false; return; } telaCheia(false); });
  }

  // Celular: o jogo abre na qualidade mais pesada e muitos aparelhos não alcançam o FPS escolhido.
  // No automático, se o FPS de verdade ficar abaixo por alguns segundos, baixa a qualidade um degrau. Se nem na mais leve melhorar, o limite é do aparelho: volta à nítida.
  const NIVEIS = ['alta', 'media', 'leve'], medida = { l: [], base: 0, espera: 0, parou: false }; let fpsReal = 0;
  const frameVisivel = () => [...document.querySelectorAll('iframe')].find(f => f.offsetWidth > 0);
  const meioDe = l => [...l].sort((a, b) => a - b)[l.length >> 1];
  function passoAuto(m, fps, nivel, alvo, agora) {   // devolve o nível a usar
    if (m.parou || agora < m.espera) { m.l = []; return nivel; }
    m.l.push(fps); if (m.l.length < 8) return nivel;
    const real = meioDe(m.l), i = NIVEIS.indexOf(nivel); m.l = [];
    if (real >= Math.min(alvo, 60) * 0.85) { m.base = 0; return nivel; }
    if (i < NIVEIS.length - 1) { if (!m.base) m.base = real; m.espera = agora + 6000; return NIVEIS[i + 1]; }
    m.parou = true; return m.base && real < m.base * 1.15 ? 'alta' : nivel;
  }
  function cuidarQualidade() {
    const f = frameVisivel(), w = f && f.contentWindow; let te = null; try { te = w && w.__tela; } catch (_) {}
    fpsReal = te && !document.hidden ? te.fps | 0 : 0;
    for (const s of el.querySelectorAll('[data-fpsreal]')) s.textContent = fpsReal || '—';
    if (!NO_CELULAR) return;
    for (const x of document.querySelectorAll('iframe')) {
      try {
        const t = x.contentWindow.__tela; if (!t || !t.aplicarNitidez || !x.contentWindow.Laya || !x.contentWindow.Laya.stage) continue;
        if (x.__lrNit && t.nitidez !== x.__lrNit) { cfg.qualidadeCel = t.nitidez; salvarCfg(); }   // mudou pelo menu do jogo: vale a escolha da pessoa
        const quer = cfg.qualidadeCel === 'auto' ? cfg.qualidadeAuto : cfg.qualidadeCel;
        if (NIVEIS.includes(quer) && t.nitidez !== quer) t.aplicarNitidez(quer);
        x.__lrNit = t.nitidez;
      } catch (_) {}
    }
    const id = f ? idDoFrame(f) : null;
    if (cfg.qualidadeCel !== 'auto' || !fpsReal || id == null) { medida.l = []; return; }
    const novo = passoAuto(medida, fpsReal, cfg.qualidadeAuto, fpsDe(id), Date.now());
    if (novo !== cfg.qualidadeAuto) { cfg.qualidadeAuto = novo; salvarCfg(); toast(novo === 'alta' ? 'O celular segurou o FPS mesmo na qualidade leve. Voltei para a nítida.' : 'Baixei a qualidade do desenho para o jogo rodar mais liso.'); }
  }
  setInterval(cuidarQualidade, 1000);
  const contasSalvas = () => { try { return (JSON.parse(localStorage.getItem('lr_launcher')).accounts || []).filter(a => a && a.id && a.user).map(a => ({ id: String(a.id), user: String(a.user), nome: String(a.charName || ''), nivel: a.level | 0 })); } catch (_) { return []; } };
  let salvas = null, passar = false;
  const fecharSalvas = () => { if (salvas) { salvas.remove(); salvas = null; } };
  async function abrirSalva(a) {
    fecharSalvas();
    const ini = document.querySelector('#lr-barra [data-b="inicio"]'); if (ini) ini.click();
    // o cartão da conta na tela inicial é quem abre: aba já aberta → vai para ela; senão entra com o login salvo
    for (let i = 0; i < 20; i++) {
const so = x => String(x).replace(/\s+/g, ''), tem = k => !!k && [a.user, a.nome].some(x => x && so(k.textContent).includes(so(x))), n = contasSalvas().findIndex(x => x.id === a.id);
      const mesmo = document.querySelector('#lr-inicio [data-i="' + n + '"]'), card = tem(mesmo) ? mesmo : [...document.querySelectorAll('#lr-inicio [data-i]')].find(k => k.textContent.includes(a.user));
      if (card) { card.click(); return; }
      await dorme(100);
    }
    toast('Escolha a conta na tela inicial.');
  }
  function mostrarSalvas(bt) {
    const l = contasSalvas(), r = bt.getBoundingClientRect(), abertas = new Set([...document.querySelectorAll('#lr-conteudo iframe')].map(f => (/[?&]aba=([^&]+)/.exec(f.src) || [])[1]));
    salvas = document.createElement('div'); salvas.className = 'salvas'; salvas.style.top = (r.bottom + 6) + 'px'; salvas.style.left = Math.max(6, Math.min(innerWidth - 296, r.left - 8)) + 'px';
    const linha = (cls, filhos) => { const e = document.createElement('div'); e.className = cls; e.append(...filhos); return e; }, com = (tag, t, cls) => { const e = document.createElement(tag); e.textContent = t; if (cls) e.className = cls; return e; };
    const botoes = l.map(a => { const b = document.createElement('button'); b.append(com('div', (a.nome || a.user)[0].toUpperCase(), 'av'), linha('nm', [com('b', a.nome || a.user), com('small', a.nome ? a.user + (a.nivel ? ' · Nv. ' + a.nivel : '') : 'Sem personagem ainda')])); if (abertas.has(a.id)) b.append(com('span', 'Aberta', 'ab')); b.onclick = () => abrirSalva(a); return b; });
    const outra = document.createElement('button'); outra.className = 'outra'; outra.append(com('i', '+'), com('span', 'Entrar com outra conta'));
    outra.onclick = () => { fecharSalvas(); const m = document.querySelector('#lr-barra [data-b="mais"]'); if (m) { passar = true; m.click(); passar = false; } };
    salvas.append(com('div', 'Contas salvas', 'tt'), linha('ls', botoes), outra); el.appendChild(salvas);
  }
  document.addEventListener('click', e => {
    const bt = e.target.closest && e.target.closest('#lr-barra [data-b="mais"]'); if (!bt || passar) return;
    if (salvas) { e.stopPropagation(); e.preventDefault(); fecharSalvas(); return; }
    if (!contasSalvas().length) return;   // nenhuma conta salva: segue direto para a tela de entrar
    e.stopPropagation(); e.preventDefault(); mostrarSalvas(bt);
  }, true);
  document.addEventListener('mousedown', e => { if (salvas && !salvas.contains(e.target) && !e.target.closest('[data-b="mais"]')) fecharSalvas(); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') fecharSalvas(); }, true); addEventListener('blur', fecharSalvas);
  const legenda = $('.leg');
  trilho.addEventListener('mouseover', e => { const b = e.target.closest('.rb'), t = b && b.querySelector('.tip'); legenda.textContent = t ? t.textContent : 'Vanguarda Launcher'; });
  trilho.addEventListener('mouseleave', () => { legenda.textContent = 'Vanguarda Launcher'; });
  $('.x').onclick = () => el.classList.add('fechado');
  addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); alternar(); } }, true);
  // as teclas também chegam pelas abas do jogo
  setInterval(() => { for (const f of document.querySelectorAll('iframe')) { try { const w = f.contentWindow; if (!w.__lrF2) { w.__lrF2 = 1; w.addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); alternar(); } }, true); } } catch (_) {} } }, 3000);

  // =====================================================================
  // Tela dividida: todas as contas logadas aparecem ao mesmo tempo.
  // A conta principal fica grande em cima; as outras dividem a parte de baixo.
  // F3 liga/desliga. Clique no nome de uma conta para trazê-la para cima.
  // =====================================================================
  const grade = { on: false, principal: null, timer: 0 };
  const cssGrade = `
  html.lrgrade #lr-conteudo{display:grid !important;gap:3px !important;background:#05060a !important;overflow:hidden !important;padding:0 !important}
  html.lrgrade #lr-conteudo > :not(.lrg-item){display:none !important}
  html.lrgrade .lrg-item{display:block !important;position:relative !important;inset:auto !important;left:auto !important;top:auto !important;right:auto !important;bottom:auto !important;
    width:auto !important;height:auto !important;min-width:0 !important;min-height:0 !important;visibility:visible !important;opacity:1 !important;transform:none !important;overflow:hidden !important;margin:0 !important;z-index:auto !important}
  html.lrgrade .lrg-item iframe{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important;display:block !important;visibility:visible !important}
  html.lrgrade .lrg-item.lrg-principal{outline:2px solid rgba(216,178,90,.55);outline-offset:-2px}
  .lrg-rot{position:absolute;z-index:5;left:50%;top:2px;transform:translateX(-50%);display:flex;gap:6px;align-items:center;background:rgba(10,10,14,.78);border:1px solid rgba(216,178,90,.35);
    color:#f3e6c4;font:600 11px/1 system-ui,sans-serif;padding:4px 8px;border-radius:999px;cursor:pointer;user-select:none;white-space:nowrap}
  .lrg-rot:hover{background:rgba(40,30,12,.92)} .lrg-rot b{color:#d8b25a;font-weight:700} .lrg-rot i{font-style:normal;opacity:.75}
  html:not(.lrgrade) .lrg-rot{display:none}`;
  const stG = document.createElement('style'); stG.textContent = cssGrade; document.head.appendChild(stG);

  // cada conta = o bloco da aba que contém o iframe (filho direto da área de conteúdo)
  function blocosDasContas() {
    const cont = document.getElementById('lr-conteudo'); if (!cont) return { cont: null, itens: [] };
    const itens = [];
    for (const f of cont.querySelectorAll('iframe')) {
      let b = f; while (b.parentElement && b.parentElement !== cont) b = b.parentElement;
      if (b.parentElement === cont && !itens.includes(b)) itens.push(b);
    }
    return { cont, itens };
  }
  const visivel = b => { const r = b.getBoundingClientRect(); return r.width > 50 && r.height > 50 && getComputedStyle(b).visibility !== 'hidden'; };
  function nomeDaConta(b) {
    const f = b.querySelector('iframe'); const j = f && jogoSync(f);
    return (j && j.jogador && (j.jogador.apelido || ('#' + j.jogador.id))) || 'carregando…';
  }
  function montarGrade() {
    const { cont, itens } = blocosDasContas();
    if (!cont || itens.length < 2) { if (grade.on) desligarGrade(true); return; }
    if (!grade.principal || !itens.includes(grade.principal)) grade.principal = itens.find(visivel) || itens[0];
    const outros = itens.filter(b => b !== grade.principal); const n = itens.length;
    // 4 contas, ou 6 ou mais: quadrados iguais (2×2, 3×2, 3×3…). 2, 3 ou 5: a principal em cima, as outras embaixo.
    const iguais = true;   // Coyote: sempre janelinhas do mesmo tamanho
    if (iguais) {
      const W = cont.clientWidth || innerWidth, H = cont.clientHeight || innerHeight; let cols = 1, melhor = -1;
      for (let k = 1; k <= n; k++) {   // maior tamanho de jogo, dando preferência a janelinhas mais largas do que altas
        const lw = W / k, lh = H / Math.ceil(n / k), nota = Math.min(lw / 1000, lh / 600) + (lw > lh ? 10 : 0);
        if (nota > melhor) { melhor = nota; cols = k; }
      }
      const linhas = Math.ceil(n / cols);
      cont.style.setProperty('grid-template-columns', `repeat(${cols},minmax(0,1fr))`, 'important');
      cont.style.setProperty('grid-template-rows', `repeat(${linhas},minmax(0,1fr))`, 'important');
    } else {
      const colsBaixo = n <= 3 ? n - 1 : 2;
      const linhasBaixo = Math.ceil(outros.length / colsBaixo);
      cont.style.setProperty('grid-template-columns', `repeat(${colsBaixo},minmax(0,1fr))`, 'important');
      cont.style.setProperty('grid-template-rows', `${linhasBaixo > 1 ? 1.2 : 1}fr repeat(${linhasBaixo},minmax(0,1fr))`, 'important');
    }
    for (const b of itens) {
      b.classList.add('lrg-item'); b.classList.toggle('lrg-principal', b === grade.principal);
      // nos quadrados iguais cada conta fica no lugar da sua aba; a principal só ganha o contorno dourado
      b.style.setProperty('order', iguais ? String(itens.indexOf(b)) : b === grade.principal ? '0' : String(1 + outros.indexOf(b)), 'important');
      b.style.setProperty('grid-column', !iguais && b === grade.principal ? '1 / -1' : 'auto', 'important');
      let r = b.querySelector(':scope > .lrg-rot');
      if (!r) { r = document.createElement('div'); r.className = 'lrg-rot'; r.title = 'Trazer esta conta para cima'; r.onclick = ev => { ev.stopPropagation(); grade.principal = b; montarGrade(); avisarTamanho(); }; b.appendChild(r); }
      const nome = nomeDaConta(b);
      const html = b === grade.principal ? `<b>★ ${esc(nome)}</b>` : iguais ? `${esc(nome)}` : `${esc(nome)} <i>↑ trazer</i>`;
      if (r.innerHTML !== html) r.innerHTML = html;
    }
  }
  // O site manda "frente:false" para as abas que não estão selecionadas e o jogo delas cai para um
  // ritmo de segundo plano (quase parado). Na tela dividida todas ficam "na frente", no FPS escolhido.
  const fpsGrade = w => { let id = null; try { id = idDoFrame(w.frameElement); } catch (_) {} return fpsDe(id); };
  function manterTodasNaFrente() {
    if (!grade.on) return;
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const w = f.contentWindow;
        if (!w.__lrFrenteGuard) {
          w.__lrFrenteGuard = 1;
          // se o site mandar "fundo" enquanto a tela está dividida, desfaz na hora
          w.addEventListener('message', ev => {
            const m = ev.data;
            if (grade.on && m && m.lr === 1 && m.tipo === 'frente' && m.frente !== true) setTimeout(() => frente(w, true), 0);
          });
        }
        frente(w, true);
      } catch (_) {}
    }
  }
  function frente(w, sim) { try { w.postMessage({ lr: 1, tipo: 'frente', frente: !!sim, fps: sim ? fpsGrade(w) : 25 }, location.origin); } catch (_) {} }
  function avisarTamanho() {
    dispatchEvent(new Event('resize'));
    for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow.dispatchEvent(new Event('resize')); } catch (_) {} }
  }
  function ligarGrade(silencioso) {
    const { itens } = blocosDasContas();
    if (itens.length < 2) { if (!silencioso) toast('As janelinhas precisam de 2 ou mais contas abertas (botão + no topo).'); return false; }
    grade.on = true; document.documentElement.classList.add('lrgrade'); montarGrade();
    clearInterval(grade.timer); grade.timer = setInterval(() => { montarGrade(); manterTodasNaFrente(); }, 1500); manterTodasNaFrente();
    setTimeout(avisarTamanho, 50); setTimeout(avisarTamanho, 600);
    if (!silencioso) toast(`${itens.length} contas em janelinhas. F3 volta ao normal.`);
    marcarRail(); return true;
  }
  function desligarGrade(silencioso) {
    grade.on = false; clearInterval(grade.timer); document.documentElement.classList.remove('lrgrade');
    const { cont, itens } = blocosDasContas();
    if (cont) { cont.style.removeProperty('grid-template-columns'); cont.style.removeProperty('grid-template-rows'); }
    for (const b of itens) { b.classList.remove('lrg-item', 'lrg-principal'); b.style.removeProperty('order'); b.style.removeProperty('grid-column'); }
    // devolve o ritmo normal: só a aba visível fica na frente
    for (const b of itens) { const f = b.querySelector('iframe'); if (f) frente(f.contentWindow, !b.hidden && b.getBoundingClientRect().width > 50); }
    // volta mostrando a conta que estava em cima: clica na aba dela na barra do site, se existir
    setTimeout(avisarTamanho, 50);
    if (!silencioso) toast('Tela normal.');
    marcarRail();
  }
  const alternarGrade = () => grade.on ? desligarGrade() : ligarGrade();
  function marcarRail() { const b = el.querySelector('[data-acao="dividir"]'); if (b) b.classList.toggle('on', grade.on); }
  addEventListener('keydown', e => { if (e.key === 'F3') { e.preventDefault(); alternarGrade(); } }, true);
  setInterval(() => { for (const f of document.querySelectorAll('iframe')) { try { const w = f.contentWindow; if (!w.__lrF3) { w.__lrF3 = 1; w.addEventListener('keydown', e => { if (e.key === 'F3') { e.preventDefault(); alternarGrade(); } }, true); } } catch (_) {} } }, 3000);

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function blocoContas(modo) {
    const lista = [...estado.placar.values()].filter(p => !modo || p.modo === modo);
    if (!lista.length) return '';
    const fmt = p => ({ arredores: p.v + ' explorações', campanha: p.v + ' rodadas', planos: p.v + ' plano(s)', multi: p.v + ' mapa(s)', gloria: '', diarias: '' }[p.modo] ?? (p.v + 'V · ' + p.d + 'D'));
    return `<div class="rot">Contas</div><div class="contas">${lista.map(p => `<div class="conta"><div class="av">${esc((p.nome || '?')[0].toUpperCase())}</div>
      <div><b>${esc(p.nome)}</b><span title="${esc(p.status)}">${esc(p.status || '—')}</span></div>${fmt(p) ? `<div class="badge">${esc(fmt(p))}</div>` : ''}</div>`).join('')}</div>`;
  }
  const ICO_EST = { ok: ['✓', 'var(--ok)', 'Feito'], hoje: ['✓', '#8fbf9a', 'Já feito hoje'], na: ['—', 'var(--mut)', 'Indisponível'], erro: ['✕', '#ff8a8f', 'Erro'], rodando: ['●', 'var(--ouro1)', 'Fazendo agora'], espera: ['○', 'var(--mut)', 'Na fila'], parado: ['■', 'var(--mut)', 'Parado'] };
  function blocoResumoDiarias() {
    const res = estado.resumo || {}; const ids = Object.keys(res); if (!ids.length) return '';
    return ids.map(id => {
      const p = estado.placar.get(+id) || {}; const lista = res[id];
      const feitos = lista.filter(r => r.est === 'ok' || r.est === 'hoje').length;
      const pct = Math.round(lista.filter(r => !['espera', 'rodando'].includes(r.est)).length / lista.length * 100);
      return `<div class="card"><div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><div class="av">${esc((p.nome || '?')[0].toUpperCase())}</div>
        <div style="flex:1"><b>${esc(p.nome || id)}</b><div class="barra" style="margin-top:6px"><div style="width:${pct}%"></div></div></div><span class="badge">${feitos}/${lista.length}</span></div>
        ${lista.map(r => { const [ic, cor, rot] = ICO_EST[r.est] || ICO_EST.espera; return `<div style="display:grid;grid-template-columns:18px 1fr auto;gap:8px;align-items:center;padding:5px 2px;border-top:1px solid var(--ln)">
          <span style="color:${cor};font-weight:700;text-align:center">${ic}</span><span>${esc(r.nome)}${r.est === 'erro' ? `<br><small style="color:#ff8a8f">${esc(r.msg)}</small>` : ''}</span>
          <small style="color:${cor}">${r.est === 'ok' ? esc(r.msg) : rot}</small></div>`; }).join('')}</div>`;
    }).join('');
  }
  // contas abertas agora (para escolher onde cada automação roda)
  function contasAbertas() {
    const l = new Map(vistas);
    for (const f of document.querySelectorAll('iframe')) { const j = jogoSync(f); if (j && j.jogador && j.jogador.id) l.set(j.jogador.id, j.jogador.apelido || ('#' + j.jogador.id)); }
    return [...l].map(([id, nome]) => ({ id, nome }));
  }
  const excluidas = modo => new Set(((cfg.excluidas || {})[modo]) || []);
  function blocoEscolhaContas(modo) {
    const l = contasAbertas(); if (!l.length) return '';
    if (modo === 'ciclo') l.forEach(x => cicloConhecer(x.id));
    const ex = excluidas(modo); const marcadas = l.filter(x => !ex.has(x.id)).length;
    return `<div class="rot" style="margin-top:10px">Rodar em (${marcadas}/${l.length})</div>${modo === 'ciclo' ? avisoPiloto('ciclo') : ''}<div class="chips">${caixaTodas(modo)}${l.map(x => `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;${ex.has(x.id) ? 'opacity:.5' : 'box-shadow:inset 0 0 0 1px rgba(216,178,90,.5)'}"><input type="checkbox" data-conta="${x.id}" data-modo="${modo}" ${ex.has(x.id) ? '' : 'checked'} style="accent-color:#d8b25a">${esc(x.nome)}${(() => { const r = porConta.get(x.id); return r && r.modo !== modo ? ` <small style="color:var(--ouro1)">· em ${esc(((AUTOMACOES[r.modo] || {}).titulo || r.modo).split(' (')[0])}</small>` : ''; })()}</label>`).join('')}</div>${l.some(x => !ex.has(x.id) && porConta.has(x.id) && porConta.get(x.id).modo !== modo) ? '<p style="margin:4px 0 0"><small style="color:var(--mut)">Contas marcadas que já estão em outra automação passam para esta. As desmarcadas continuam no que estão fazendo.</small></p>' : ''}`;
  }
  const caixaTodas = modo => { const l = contasAbertas(), ex = excluidas(modo); return `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" data-todas="${modo}" ${l.every(x => !ex.has(x.id)) ? 'checked' : ''}> Todas</label>`; };
  const caixaConta = (modo, x) => `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;${excluidas(modo).has(x.id) ? 'opacity:.5' : 'box-shadow:inset 0 0 0 1px rgba(216,178,90,.5)'}"><input type="checkbox" data-conta="${x.id}" data-modo="${modo}" ${excluidas(modo).has(x.id) ? '' : 'checked'}> ${esc(x.nome)}</label>`;
  function renderPiloto() {
    const l = contasAbertas(), on = cfg.pilotoLigado; l.forEach(x => pilotoConhecer(x.id));
    return `<div class="card"><h3>Piloto automático ${on ? '<span class="chip" style="color:var(--ok)">ligado</span>' : ''}</h3><p>Cada conta faz sozinha as tarefas marcadas, na hora certa. Contas que entrarem depois começam sozinhas.</p><div class="linha">
      ${on ? `<button class="btn stop" data-piloto="0">${svg('stop', 15)} Desligar</button>` : `<button class="btn pri" data-piloto="1">${svg('play', 15)} Ligar piloto</button>`}</div></div>` +
      (l.length ? TAREFAS_PILOTO.map(([t, n]) => DESLIGADAS.has(t) ? `<div class="card"><h3><s>${n}</s></h3><small class="desl">Desabilitado</small></div>` : `<div class="card"><h3>${n}</h3>${avisoPiloto(t)}<div class="chips">${caixaTodas('p_' + t)}${l.map(x => caixaConta('p_' + t, x)).join('')}</div>${t === 'ciclo' ? caixaDiamantes(l) : ''}</div>`).join('') : '<div class="vazio">Entre em uma conta para escolher as tarefas. Para abrir outra conta, use o + no topo.</div>') +
      blocoContas('piloto');
  }
  function renderAutomacao(k) {
    if (DESLIGADAS.has(k)) return `<div class="card"><h3><s>${AUTOMACOES[k].titulo}</s></h3><small class="desl">Desabilitado</small><p>${k === 'natal' ? 'O evento de Natal acabou.' : 'Esta automação está desabilitada. Você ainda pode jogar normalmente, sem o bot.'}</p></div>`;
    const a = AUTOMACOES[k]; const rodando = rodandoModo(a.modo);
    return `<div class="card"><h3>${a.titulo}</h3><p>${a.desc}</p>${rodando ? '' : blocoEscolhaContas(a.modo)}${k === 'ciclo' && contasAbertas().length ? caixaDiamantes(contasAbertas()) : ''}<div class="linha">
      ${rodando ? `<button class="btn stop" data-parar="${a.modo}">${svg('stop', 15)} Parar</button>` : `<button class="btn pri" data-iniciar="${a.modo}">${svg('play', 15)} Iniciar nas contas marcadas</button>`}
      </div></div>${[...estado.placar.values()].some(p => p.modo === a.modo) ? (a.modo === 'diarias' && estado.resumo && Object.keys(estado.resumo).length ? blocoResumoDiarias() : blocoContas(a.modo)) : ''}${estado.msg ? `<p style="color:#e0a060">${esc(estado.msg)}</p>` : ''}`;
  }
  // valor mostrado no painel: o da conta em edição (se tiver próprio) ou o padrão
  const vc = k => editConta != null && POR_CONTA.has(k) ? cc(editConta, k) : cfg[k];
  const proprio = k => editConta != null && cfg.porConta[editConta] && Object.prototype.hasOwnProperty.call(cfg.porConta[editConta], k);
  const marca = k => proprio(k) ? ' <small style="color:#d8b25a">● desta conta</small>' : '';
  const sw = (k, txt, sub) => { const so = editConta != null && !POR_CONTA.has(k);
    return `<div class="campo"${so ? ' style="opacity:.55"' : ''}><div>${txt}${marca(k)}${sub || so ? `<br><small style="color:var(--mut)">${sub || ''}${so ? (sub ? ' · ' : '') + 'vale para todas as contas' : ''}</small>` : ''}</div><label class="sw"><input type="checkbox" data-c="${k}" ${vc(k) ? 'checked' : ''} ${so ? 'disabled' : ''}><span></span></label></div>`; };
  // seletor "configurar para": padrão (todas) ou uma conta específica
  function barraConta() {
    const l = contasAbertas();
    const nome = id => (l.find(x => x.id === id) || {}).nome || ('#' + id);
    const temProprio = id => cfg.porConta[id] && Object.keys(cfg.porConta[id]).length;
    const ids = [...new Set([...l.map(x => x.id), ...Object.keys(cfg.porConta).map(Number).filter(temProprio)])];
    const opts = `<option value="" ${editConta == null ? 'selected' : ''}>Padrão (todas as contas)</option>` + ids.map(id => `<option value="${id}" ${editConta === id ? 'selected' : ''}>${esc(nome(id))}${temProprio(id) ? ' ●' : ''}</option>`).join('');
    const n = editConta != null && temProprio(editConta) ? Object.keys(cfg.porConta[editConta]).length : 0;
    return `<div class="card" style="border-color:rgba(216,178,90,.35)"><div class="campo empilha"><div>Configurar para<br><small style="color:var(--mut)">${editConta == null ? 'vale para todas as contas que não tiverem configuração própria' : 'só esta conta — o que não mudar aqui segue o padrão'}</small></div><select data-editconta>${opts}</select></div>${n ? `<div class="linha"><button class="btn sec" data-resetconta="${editConta}">Voltar esta conta ao padrão (${n} ajuste${n > 1 ? 's' : ''})</button></div>` : ''}</div>`;
  }
  function renderMinas() {
    const partes = [];
    for (const { nome, lista } of minasEstado.contas.values()) {
      const e = lista.filter(m => m.elite).length, cm = lista.length - e, col = lista.reduce((a, m) => a + m.coletar, 0);
      partes.push(`<div class="rot">${esc(nome)}</div><div class="chips"><span class="chip el">◆ ${e} elite</span><span class="chip">◇ ${cm} comum</span><span class="chip">${col} para coletar</span></div>` +
        lista.sort((a, b) => b.elite - a.elite || a.prox - b.prox).map(m => {
          const ciclo = 3600e3; const pct = Math.max(0, Math.min(100, 100 - (m.prox - Date.now()) / ciclo * 100));
          return `<div class="mina"><i class="${m.elite ? 'el' : ''}">${m.elite ? '◆' : '◇'}</i><div><b>${m.elite ? 'Mina Elite' : 'Mina Comum'}</b> <small>${m.andar === 3 ? '1º piso' : m.andar === 9 ? '5º piso' : m.andar === 16 ? 'último piso (grande)' : 'andar ' + m.andar}</small><br><small>${esc(m.nomePlano)} · ${m.posPlano}º no transmissor</small>
            <div class="barra"><div style="width:${pct}%"></div></div><small>próximo em ${mmss(m.prox - Date.now())} · acaba em ${mmss(m.fim - Date.now())}</small></div><span class="badge">${m.coletar}×</span></div>`;
        }).join(''));
    }
    return `<div class="card"><h3>Minas dos planos</h3><p>Atualiza sozinho a cada 2 minutos — sem abrir a janela do jogo.</p><div class="linha"><button class="btn" data-coletar>${coletando ? 'Coletando…' : 'Coletar tudo'}</button><button class="btn sec" data-minas>Atualizar agora</button></div>${sw('minasAuto', 'Coletar sozinho', 'a cada 10 minutos, em todas as contas abertas')}</div>` +
      (partes.join('') || '<div class="vazio">Carregando minas…</div>');
  }
  const partesAbertas = new Set(['jogo']);   // quais partes das configurações ficam abertas
  el.addEventListener('toggle', e => { const k = e.target.dataset && e.target.dataset.parte; if (k && e.target.isConnected) partesAbertas[e.target.open ? 'add' : 'delete'](k); }, true);
  function renderConfig() {
    const opcoesCamp = (window.__lrCampanhas || []).map(t => `<option value="${t.CampaignId}" ${+vc('campanha') === +t.CampaignId ? 'selected' : ''}>Nv ${t.MinLevel}-${t.MaxLevel} · ${esc(t.CampaignName)}</option>`).join('') || `<option>${vc('campanha')}</option>`;
    const parte = (k, titulo, html) => `<details class="card parte" data-parte="${k}" ${partesAbertas.has(k) ? 'open' : ''}><summary>${titulo}</summary>${html}</details>`;
    return barraConta() + parte('jogo', 'Jogo e conexão', `<div class="campo"><div>FPS do jogo${marca('fps')}<br><small style="color:var(--mut)">o normal é 60. O 90 está em teste: deixa o jogo mais liso e pesa mais</small></div><select data-c="fps">${FPS_EXTRAS.map(n => `<option value="${n}" ${fpsDe(editConta) === n ? 'selected' : ''}>${n}${n > 60 ? ' (teste)' : ''}</option>`).join('')}</select></div><div class="campo"><div>FPS de verdade agora<br><small style="color:var(--mut)">${NO_CELULAR ? 'se ficar abaixo do escolhido, o limite é do celular ou da economia de bateria' : 'o que o jogo está conseguindo na conta aberta'}</small></div><b data-fpsreal>${fpsReal || '—'}</b></div>${NO_CELULAR ? `<div class="campo"><div>Qualidade do desenho<br><small style="color:var(--mut)">mais leve deixa o jogo mais liso</small></div><select data-c="qualidadeCel">${[['auto', 'Automática'], ['alta', 'Alta'], ['media', 'Média'], ['leve', 'Leve']].map(([v, n]) => `<option value="${v}" ${cfg.qualidadeCel === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>` : ''}${sw('reconectar', 'Reconexão automática', 'se a conexão cair, entra de novo e continua o que estava fazendo')}`)
      + parte('lutas', 'Lutas', `${sw('autoLuta', 'Ligar o Auto nas lutas', 'liga sozinho quando a luta começa. Na Arena, no Coliseu e no campo de batalha, só com o bot iniciado')}${sw('aberturaPvp', 'Abertura na Arena, Coliseu e campo de batalha', 'só com o bot iniciado: usa as teclas abaixo antes de ligar o Auto')}<div class="campo"><div>Sequência de abertura${marca('aberturaTeclas')}<br><small style="color:var(--mut)">teclas do atalho, separadas por vírgula (1-5, Q, E, R, F, Z, X)</small></div><input data-c="aberturaTeclas" value="${esc(vc('aberturaTeclas'))}" style="width:90px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>${sw('lutaRapida', 'Lutas aceleradas', 'experimental — tira a trava de 60 nas lutas')}`)
      + parte('pvp', 'Arena e Coliseu', `${DESLIGADAS.has('pvp') ? '<div class="campo"><div><s>Coliseu e Arena automáticos</s></div><small class="desl">Desabilitado</small></div>' : sw('pvpAuto', 'Coliseu e Arena automáticos', 'entra sozinho quando o horário abre, mesmo com o piloto desligado')}${sw('pvpUmaPorVez', 'Coliseu: uma conta procura por vez', 'assim as suas contas não se enfrentam')}${sw('dividirPvp', 'Dividir a tela na Arena/Coliseu', 'mostra todas as contas ao começar (F3 alterna)')}${sw('memoriaEquipe', 'Economizar memória em todos os eventos', 'com 3 ou mais contas no PC, ou 2 no celular, usa desenhos mais leves enquanto uma automação roda')}`)
      + parte('campanha', 'Campanha, guilda e planos', `<div class="campo"><div>Campanha da varredura${marca('campanha')}</div><select data-c="campanha">${opcoesCamp}</select></div><div class="campo"><div>Contribuição diária de ouro${marca('contribuicaoOuro')}<br><small style="color:var(--mut)">0 = não contribui. Ex.: 50000000 = 50 milhões</small></div><input data-c="contribuicaoOuro" inputmode="numeric" value="${esc(vc('contribuicaoOuro') || 0)}" style="width:110px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>${sw('protetor', 'Atacar as torres dos pisos', 'derrotar o Protetor de cada piso para dominar')}`)
      + parte('menu', 'Menu e atalhos', `${NO_CELULAR ? '<p>No celular o menu fica sempre só com os ícones, para sobrar espaço para o jogo.</p>' : sw('menuNomes', 'Mostrar os nomes no menu', 'desligado, o menu fica só com os ícones') + sw('menuSomeLuta', 'Esconder os nomes durante a luta', 'o menu vira só ícones quando a luta começa e volta 20 segundos depois que ela acaba')}${sw('natalSempre', 'Mostrar a Equipe de Natal o ano todo', 'desligado, ela só aparece na época do evento')}<p style="margin-top:12px">F2 abre e fecha este painel. F3 liga a tela dividida. O botão vermelho para tudo, com dois cliques.</p>`)
      + `
      ${blocoAtualizacao()}
      ${APP ? `<p style="color:var(--mut);font-size:11px;text-align:center">Vanguarda Launcher · licença MIT · versão ${esc(APP.versao || '')}${infoAtu() && infoAtu().painel !== infoAtu().app ? ' · painel v' + esc(infoAtu().painel) : ''}</p>` : ''}`;
  }
  // ---------- atualização automática (o launcher baixa o painel novo do GitHub; vale ao recarregar) ----------
  const infoAtu = () => { try { return APP && APP.atualizacao ? APP.atualizacao() : null; } catch (_) { return null; } };
  let atualizando = false;
  async function atualizarLauncher() {
    if (atualizando || !APP.atualizarAgora) return; const bt = $('.rb.atu');
    if (modosRodando().length && !confirm('Se houver versão nova, a tela recarrega e as automações ligadas param. Atualizar agora?')) return;
    atualizando = true; if (bt) bt.classList.add('indo'); toast('Procurando atualização…');
    let r; try { r = await APP.atualizarAgora(); } catch (e) { r = { estado: 'erro', erro: e.message }; }
    atualizando = false; if (bt) bt.classList.remove('indo'); marcarAtu();
    if (r.estado === 'baixado') { try { localStorage.setItem('coyote_atualizou', r.versao); } catch (_) {} toast('Versão ' + r.versao + ' baixada. Recarregando…'); setTimeout(() => APP.recarregar(), 1200); }
    else if (r.estado === 'igual') toast('Você já está na versão mais nova.');
    else if (r.estado === 'launcher') { toast('Esta versão precisa ser baixada de novo. Abrindo a página…'); APP.baixarLauncher(); }
    else toast('Não consegui atualizar agora. Tente de novo daqui a pouco.' + (r.erro ? ' (' + r.erro + ')' : ''));
    desenharSecao();
  }
  function marcarAtu() {
    const a = infoAtu(), bt = $('.rb.atu'); if (!a || !bt) return; const novo = a.disponivel || a.launcherNovo;
    bt.classList.toggle('novo', !!novo && !a.baixouAgora); bt.querySelector('.tip').textContent = novo ? 'Atualizar para a versão ' + novo.versao : 'Atualizar o launcher';
    if (novo && !window.__cyAvisou) { window.__cyAvisou = true; toast('Saiu a versão ' + novo.versao + ' do Vanguarda Launcher. Clique no botão de atualizar.'); }
  }
  setTimeout(marcarAtu, 5000); setInterval(marcarAtu, 60000);
  try { const v = localStorage.getItem('coyote_atualizou'); if (v) { localStorage.removeItem('coyote_atualizou'); setTimeout(() => toast('Vanguarda Launcher atualizado para a versão ' + v + ' ✔'), 1500); } } catch (_) {}
  // Ao abrir: procura versão nova, baixa e recarrega já atualizado, antes de as contas começarem.
  // Sem internet ou com o GitHub fora do ar, abre normalmente. A mesma versão nunca é tentada duas vezes seguidas (evita ficar recarregando).
  async function atualizarAoAbrir(limite = 12000) {
    const a = infoAtu(); if (!cfg.atualizarAoAbrir || !a || !a.repo || !APP.atualizarAgora || atualizando) return 'desligado';
    atualizando = true;
    const capa = document.createElement('div'); capa.id = 'lrp-atu'; capa.setAttribute('role', 'status');
    capa.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;justify-items:center;gap:14px;background:#0a0a0b;color:#f5f2ea;font:600 15px "Segoe UI",sans-serif';
    capa.innerHTML = '<span style="color:#d8b25a">' + svg('atualizar', 34) + '</span><span>Procurando atualização…</span>';
    document.body.appendChild(capa); try { capa.querySelector('svg').animate([{ transform: 'rotate(0)' }, { transform: 'rotate(360deg)' }], { duration: 1100, iterations: Infinity }); } catch (_) {}
    let passou = false; const pedido = APP.atualizarAgora().catch(e => ({ estado: 'erro', erro: e.message }));
    const res = await Promise.race([pedido, dorme(limite).then(() => { passou = true; return { estado: 'demorou' }; })]);
    const fechar = () => { capa.remove(); atualizando = false; marcarAtu(); };
    if (passou) { fechar(); pedido.then(x => { if (x.estado === 'baixado') toast('Versão ' + x.versao + ' baixada. Ela entra na próxima vez que você abrir.'); }); return 'demorou'; }
    if (res.estado !== 'baixado') { fechar(); return res.estado; }
    let repetida = true; try { repetida = sessionStorage.getItem('lrp_atu') === res.versao; sessionStorage.setItem('lrp_atu', res.versao); } catch (_) {}
    if (repetida || modosRodando().length) { fechar(); toast('Versão ' + res.versao + ' baixada. Ela entra na próxima vez que você abrir.'); return 'depois'; }
    try { localStorage.setItem('coyote_atualizou', res.versao); } catch (_) {}
    capa.lastChild.textContent = 'Abrindo a versão ' + res.versao + '…'; await dorme(700); APP.recarregar(); return 'recarregou';
  }
  function blocoAtualizacao() {
    const a = infoAtu(); if (!a || !a.repo) return ''; const novo = a.disponivel || a.launcherNovo;
    return `<div class="card"><h3>Atualização</h3><p>Versão em uso: <b>${esc(a.painel)}</b>${novo ? ` · nova: <b>${esc(novo.versao)}</b>${novo.novidades ? '<br>' + esc(novo.novidades) : ''}` : ''}</p>
      <button class="btn pri" data-atualizar style="margin-top:10px">${svg('atualizar', 15)} Atualizar agora</button>
      ${sw('atualizarAoAbrir', 'Atualizar ao abrir', 'procura versão nova toda vez que o launcher abre e já entra atualizado')}</div>`;
  }
  el.addEventListener('click', e => { if (e.target.closest('[data-atualizar]')) atualizarLauncher(); });

  // ---------- Patch Notes ----------
  const notasLidas = () => { try { return localStorage.getItem('lrp_notas') === NOTAS[0].v; } catch (_) { return true; } };
  function marcarNotas() { const b = el.querySelector('.rb[data-s="notas"]'); if (b) { b.classList.toggle('naolida', !notasLidas()); } }
  function renderNotas() {
    try { localStorage.setItem('lrp_notas', NOTAS[0].v); } catch (_) {} marcarNotas();
    const tipos = { novo: 'Novo', melhoria: 'Melhoria', corrigido: 'Corrigido' }, uso = (infoAtu() || {}).painel;
    const cab = n => `<span>${n.v}${n.t ? ' · ' + esc(n.t) : ''}</span>${n.v === uso ? '<span class="uso">em uso</span>' : ''}<small>${n.d}</small>`;
    return NOTAS.map(n => `<div class="card nota"><div class="cab">${cab(n)}</div><ul>${n.i.map(([t, x]) => `<li class="${t}"><b>${tipos[t]}</b>${esc(x)}</li>`).join('')}</ul></div>`).join('');
  }
  marcarNotas();

  // ---------- Visual: trocar imagens do jogo (só no app) ----------
  let imagens = [];
  function listarImagens() {
    const vistos = new Map();
    for (const f of document.querySelectorAll('iframe')) {
      try {
        for (const e of f.contentWindow.performance.getEntriesByType('resource')) {
          const u = e.name; if (!/\/h5\/(assets|r)\/.*\.(webp|png|jpe?g)/i.test(u)) continue;
          const chave = u.replace(/\?.*$/, '').replace(/^https?:\/\/[^/]+/, '');
          if (!vistos.has(chave)) vistos.set(chave, { url: u, chave, tam: e.encodedBodySize || 0 });
        }
      } catch (_) {}
    }
    imagens = [...vistos.values()].sort((a, b) => b.tam - a.tam).slice(0, 60);
    if (secao === 'visual') renderizar();
  }
  const miniCache = new Map();
  function preencherMinis() {
    for (const im of corpo.querySelectorAll('img[data-mini]')) {
      const t = im.dataset.mini; if (im.src) continue;
      if (miniCache.has(t)) { im.src = miniCache.get(t); continue; }
      fonteCastelo(t, 0.22).then(c => { const u = c.toDataURL('image/jpeg', 0.82); miniCache.set(t, u); im.src = u; }).catch(() => { im.alt = 'sem imagem'; });
    }
  }
  async function miniaturasSala() {
    for (const im of corpo.querySelectorAll('img[data-msala]')) {
      const id = im.dataset.msala, k = 'sala:' + id; if (im.src) continue;
      try { if (!miniCache.has(k)) miniCache.set(k, pintarSala(id, await carregarImg(baseTema(id)), .22).toDataURL('image/jpeg', .85)); im.src = miniCache.get(k); } catch (_) { im.alt = 'sem imagem'; }
    }
  }
  function renderVisual() {
    const temas = APP ? (APP.temas() || {}) : {};
    const ativos = Object.keys(temas).filter(k => k.startsWith('/'));
    const vc = VIS;
    const temProprio = !!temas['castelo:proprio'];
    const cards = TEMAS_CASTELO.filter(([id]) => id !== 'proprio' || APP).map(([id, titulo]) => {
      const vazio = id === 'proprio' && !temProprio;
      return `<div class="img ${vc.castelo === id ? 'ativo' : ''}" data-fcastelo="${id}" style="aspect-ratio:1.58">${vazio ? `<div style="display:grid;place-items:center;height:100%;color:var(--mut);text-align:center;padding:8px">+ escolher imagem<br><small>1596×1009</small></div>` : `<img data-mini="${id}">`}<small>${titulo}</small></div>`;
    }).join('');
    const blocoCastelo = `<div class="card"><h3>Tema do castelo (tela inicial)</h3><p>Troca na hora, em todas as contas — sem recarregar e sem relogar. Os temas recolorem as árvores, a grama e o céu; os prédios ficam no lugar. Também dá para usar uma imagem sua de 1596×1009.</p>
        <div class="linha"><a class="btn sec" href="${CAST_URL(0)}" download="castelo-original.webp" style="text-decoration:none">Baixar original</a>${temProprio && vc.castelo !== 'proprio' ? '' : ''}</div></div>
      <div class="card">${sw('particulas', 'Efeitos animados', 'pétalas na Cerejeira, neve no Inverno, folhas no Outono, vaga-lumes na Noite')}</div>
      <div class="grade" style="grid-template-columns:1fr 1fr">${cards}</div>`;
    const opcCrit = [['vermelho', 'Clássico vermelho forte'], ['flash', 'Clássico dourado (original do Flash)'], ['novo', 'Atual do jogo']];
    const blocoNumeros = `<div class="card"><h3>Números de dano</h3><p>Volta o visual antigo do crítico: números estilizados, "Crítico" desenhado e a mancha de sangue atrás (imagens originais da época do Flash). Vale a partir da próxima luta.</p>
      <div class="campo"><div>Crítico</div><select data-c="estiloCritico">${opcCrit.map(([v, n]) => `<option value="${v}" ${(cfg.estiloCritico || 'vermelho') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${sw('danoNormalClassico', 'Dano normal com números clássicos', 'usa os mesmos números antigos no dano comum')}</div>`;
    const fundos = Array.from({ length: 17 }, (_, i) => i + 1);
    const blocoBatalha = `<div class="card"><h3>Fundo das batalhas</h3><p>17 cenários de luta do servidor. O escolhido vale para todas as lutas e entra na próxima luta, sem recarregar.</p></div>
      <div class="grade"><div class="img ${!vc.batalha ? 'ativo' : ''}" data-fbatalha="0" style="display:grid;place-items:center;color:var(--mut)">Original</div>${fundos.map(n => `<div class="img ${vc.batalha === n ? 'ativo' : ''}" data-fbatalha="${n}"><img loading="lazy" src="${BAT_URL(n)}"><small>Cenário ${n}</small></div>`).join('')}</div>`;
    const cartaoSala = (v, img, nome) => `<div class="img ${String(vc.sala || 0) === String(v) ? 'ativo' : ''}" data-fsala="${v}">${img ? `<img loading="lazy" src="${img}">` : ''}<small>${nome}</small></div>`;
    const imgSala = temas['sala:proprio'];
    const blocoSala = `<div class="card"><h3>Fundo da sala de espera (Arena e Coliseu)</h3><p>Troca na hora, em todas as contas, sem recarregar. Não pesa: a imagem entra no lugar da original, uma vez só. Os primeiros são temas exclusivos do launcher. Também dá para usar uma imagem sua de 1980×1020; clique nela de novo para trocar.</p></div>
      <div class="grade"><div class="img ${!vc.sala ? 'ativo' : ''}" data-fsala="0" style="display:grid;place-items:center;color:var(--mut)">Original</div>${Object.keys(TEMAS_SALA).map(id => `<div class="img ${vc.sala === id ? 'ativo' : ''}" data-fsala="${id}"><img data-msala="${id}"><small>${TEMAS_SALA[id][0]}</small></div>`).join('')}${cartaoSala('arena', SALA_URL(1), 'Arena')}${cartaoSala('coliseu', SALA_URL(2), 'Coliseu')}${fundos.map(n => cartaoSala(n, BAT_URL(n), 'Cenário ' + n)).join('')}${!APP ? '' : imgSala ? cartaoSala('proprio', 'lrtema://img/' + encodeURIComponent(imgSala) + '?v=' + versaoSala, 'Sua imagem') : `<div class="img" data-fsala="proprio" style="display:grid;place-items:center;color:var(--mut);text-align:center">+ sua imagem</div>`}</div>`;
    const blocoTitulos = `<div class="card">${sw('progressoTitulo', 'Progresso de títulos', 'janelinha na sala da Arena e do Coliseu e no Campo de Batalha: quanto você já tem e quanto falta para o próximo título. Arraste para onde quiser')}</div>`;
    if (!APP) return blocoTitulos + blocoCastelo + blocoSala + blocoNumeros + blocoBatalha;
    return blocoTitulos + blocoCastelo + blocoSala + blocoNumeros + blocoBatalha + `<div class="card"><h3>Trocar qualquer imagem</h3><p>Clique numa imagem que o jogo acabou de carregar e escolha uma sua para colocar no lugar. Use o mesmo tamanho da original (aparece embaixo) — folhas de sprites com tamanho diferente ficam desalinhadas.</p>
      <div class="linha"><button class="btn sec" data-listar>Ler imagens de novo</button><button class="btn sec" data-recarregar>Recarregar abas</button><button class="btn sec" data-pasta>Abrir pasta de temas</button></div></div>
      ${ativos.length ? `<div class="rot">Trocas ativas (${ativos.length})</div>` + ativos.map(k => `<div class="mina"><i>🖼</i><div><b>${esc(k.split('/').pop())}</b><small>${esc(k)}</small></div><button class="btn stop" data-remover="${esc(k)}" style="padding:6px 10px">Remover</button></div>`).join('') : ''}
      <div class="rot">Imagens carregadas agora</div>
      ${imagens.length ? `<div class="grade">${imagens.map(i => `<div class="img ${temas[i.chave] ? 'ativo' : ''}" data-trocar="${esc(i.chave)}" title="${esc(i.chave)}"><img loading="lazy" src="${esc(i.url)}"><small data-dim="${esc(i.url)}">${Math.round(i.tam / 1024)} KB</small></div>`).join('')}</div>` : '<div class="vazio">Ande pelo jogo (castelo, arredores…) e clique em "Ler imagens de novo".</div>'}`;
  }
  async function trocarImagem(chave) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      const buf = new Uint8Array(await f.arrayBuffer());
      await APP.salvarTema(chave, f.name, buf);
      toast('Imagem trocada. Clique em "Recarregar abas" para ver.'); renderizar();
    };
    inp.click();
  }

  // ---------- Relatório de ganhos (Vanguarda) ----------
  // Soma o que sobe (ganhou) e o que desce (gastou) em cada conta, por dia do jogo (vira às 5h). Fica só neste computador.
  const G_CAMPOS = [['ouro', 'Ouro'], ['cristais', 'Cristais'], ['diamantes', 'Diamantes'], ['diamantesVinculados', 'Vinculados']];
  let ganhos = (() => { try { return JSON.parse(localStorage.getItem('coyote_ganhos') || '{}') || {}; } catch (_) { return {}; } })();
  let diasGanhos = 1;
  function ganhosMedir(j, mem, dia, agora) {
    const g = j.jogador; if (mem.j !== j) { mem.j = j; mem.desde = agora; mem.v = null; return false; }   // entrou/reconectou: recomeça a medida
    if (agora - mem.desde < 15000) return false;                                                        // espera os números carregarem
    const v = {}; for (const [k] of G_CAMPOS) if (g[k] != null && isFinite(+g[k])) v[k] = +g[k];
    const ant = mem.v; mem.v = v; if (!ant) return false;
    let mudou = false; const d = ganhos[dia] = ganhos[dia] || {}; const r = d[g.id] = d[g.id] || { nome: '', mais: {}, menos: {}, p0: g.poder | 0 };
    r.nome = g.apelido || r.nome; if (!r.p0) r.p0 = g.poder | 0; if (r.p1 !== (g.poder | 0)) { r.p1 = g.poder | 0; mudou = true; }
    for (const k in v) if (k in ant && v[k] !== ant[k]) { const x = v[k] - ant[k], o = x > 0 ? r.mais : r.menos; o[k] = (o[k] || 0) + Math.abs(x); mudou = true; }
    return mudou;
  }
  setInterval(() => {
    let mudou = false;
    for (const f of document.querySelectorAll('iframe')) { try { const j = jogoSync(f); if (j && j.jogador && j.jogador.id) mudou = ganhosMedir(j, f.__ganhos = f.__ganhos || {}, diaJogo(), Date.now()) || mudou; } catch (_) {} }
    if (mudou) { try { const ds = Object.keys(ganhos).sort((a, b) => ordemDia(b) - ordemDia(a)); for (const d of ds.slice(31)) delete ganhos[d]; localStorage.setItem('coyote_ganhos', JSON.stringify(ganhos)); } catch (_) {} if (secao === 'ganhos') desenharSecao(); }
  }, 3000);
  const ordemDia = d => { const [a, m, x] = d.split('-').map(Number); return a * 10000 + m * 100 + x; };
  function ganhosSomar(nDias) {
    const lim = new Date(Date.now() - 5 * 3600e3 - (nDias - 1) * 864e5), min = lim.getFullYear() * 10000 + (lim.getMonth() + 1) * 100 + lim.getDate(); const t = {};
    for (const d of Object.keys(ganhos).filter(d => ordemDia(d) >= min).sort((a, b) => ordemDia(a) - ordemDia(b))) for (const [id, r] of Object.entries(ganhos[d])) {
      const o = t[id] = t[id] || { nome: '', mais: {}, menos: {}, poder: 0 }; o.nome = r.nome || o.nome; o.poder += (r.p1 || r.p0) - r.p0;
      for (const [k] of G_CAMPOS) { o.mais[k] = (o.mais[k] || 0) + (r.mais[k] || 0); o.menos[k] = (o.menos[k] || 0) + (r.menos[k] || 0); }
    }
    return t;
  }
  function renderGanhos() {
    const t = ganhosSomar(diasGanhos), ids = Object.keys(t);
    const cartao = (nome, r) => `<div class="card"><h3>${esc(nome)}</h3>${G_CAMPOS.map(([k, n]) => `<div class="campo"><div>${n}</div><div style="text-align:right"><b style="color:var(--ok)">+${fmtN(r.mais[k])}</b> <small style="color:#ff8a8f">−${fmtN(r.menos[k])}</small></div></div>`).join('')}<div class="campo"><div>Poder</div><b>${r.poder >= 0 ? '+' : '−'}${fmtN(Math.abs(r.poder))}</b></div></div>`;
    const total = { mais: {}, menos: {}, poder: 0 }; for (const id of ids) { total.poder += t[id].poder; for (const [k] of G_CAMPOS) { total.mais[k] = (total.mais[k] || 0) + t[id].mais[k]; total.menos[k] = (total.menos[k] || 0) + t[id].menos[k]; } }
    return `<div class="linha">${[[1, 'Hoje'], [7, '7 dias'], [30, '30 dias']].map(([n, x]) => `<button class="btn ${diasGanhos === n ? 'pri' : ''}" data-ganhos="${n}">${x}</button>`).join('')}</div>` +
      (ids.length ? (ids.length > 1 ? cartao('Todas as contas', total) : '') + ids.map(id => cartao(t[id].nome || '#' + id, t[id])).join('') : '<div class="vazio">Ainda não há ganhos registrados. A contagem começa quando uma conta entra no jogo.</div>') +
      '<p style="color:var(--mut);font-size:12px">Conta só enquanto a conta está aberta neste launcher. Itens da bolsa não entram na soma.</p>';
  }

  // ---------- Contas (painel geral) e histórico de PvP ----------
  const fmtN = n => { n = +n || 0; const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' bi' : a >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' mi' : a >= 1e4 ? Math.round(n / 1e3) + ' mil' : n.toLocaleString('pt-BR'); };
  const NOME_CENA = { castelo: 'No castelo', batalha: 'Em batalha', sala: 'Na sala PvP', cidade: 'Nos arredores', planos: 'Nos planos', campanha: 'Na campanha', ceu: 'No céu' };
  function linhaTaxa(est) { return est.n ? `<b style="color:${est.taxa >= 50 ? 'var(--ok)' : '#ff8a8f'}">${est.taxa}%</b> <small>(${est.v}V · ${est.d}D)</small>` : '<small style="color:var(--mut)">sem lutas</small>'; }
  function renderContas() {
    const cards = [];
    for (const f of document.querySelectorAll('iframe')) {
      const j = jogoSync(f);
      if (!j || !j.jogador || !j.jogador.id) { cards.push(`<div class="card"><h3>Carregando…</h3><p>${f.__retomar ? 'Reconectando esta conta.' : 'A aba ainda está entrando no jogo.'}</p></div>`); continue; }
      const g = j.jogador; const cn = j.cena && j.cena.raiz && j.cena.raiz.name;
      const queda = j._quedaAvisada ? '<span class="chip" style="color:#ff8a8f">conexão caiu</span>' : j.sessaoTomada ? '<span class="chip" style="color:#ff8a8f">aberta em outro lugar</span>' : '<span class="chip" style="color:var(--ok)">● online</span>';
      const hoje = estatisticas(x => x.contaId === g.id && x.t >= hojeIni());
      const it = (rot, val) => `<div style="background:var(--bg2);border-radius:8px;padding:6px 8px"><small style="color:var(--mut)">${rot}</small><br><b>${val}</b></div>`;
      cards.push(`<div class="card"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><h3 style="margin:0;flex:1">${esc(g.apelido)} <small style="color:var(--mut);font-weight:400">nv ${g.nivel} · ${classeDe(g.job | 0)}</small></h3>${queda}</div>
        <p style="margin:0 0 8px">${esc(NOME_CENA[cn] || cn || '—')} · ${esc((estado.placar.get(g.id) || {}).status || 'sem automação')}</p>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
          ${it('Poder', fmtN(g.poder))}${it('Ouro', fmtN(g.ouro))}${it('Cristais', fmtN(g.cristais))}
          ${it('Diamantes', fmtN(g.diamantes))}${it('Vinculados', fmtN(g.diamantesVinculados))}${it('Energia', (j.mapaMundi && j.mapaMundi.energia) ?? '—')}
          ${it('Essência', (j.castelo && j.castelo.energiaPlanos) ?? (j.planos && j.planos.energyLeft) ?? '—')}${it('PvP hoje', linhaTaxa(hoje))}${it('Minas', (() => { const m = minasEstado.contas.get(g.id); return m ? m.lista.length + ' (' + m.lista.reduce((a, x) => a + x.coletar, 0) + ' p/ coletar)' : '—'; })())}
        </div></div>`);
    }
    return `<div class="card"><h3>Todas as contas</h3><p>Atualiza sozinho. A reconexão automática está ${cfg.reconectar === false ? '<b>desligada</b>' : '<b style="color:var(--ok)">ligada</b>'} no padrão (cada conta pode ter o seu ajuste em Configurações).</p>${reconexao.log.length ? `<p><small>Últimas reconexões: ${reconexao.log.slice(-3).map(r => esc(r.nome) + ' às ' + new Date(r.t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })).join(' · ')}</small></p>` : ''}</div>` +
      (cards.join('') || '<div class="vazio">Nenhuma conta aberta.</div>');
  }
  function blocoHistorico() {
    const ini = hojeIni(); const sem = Date.now() - 7 * 864e5;
    const contasH = [...new Map(historico.map(x => [x.contaId, x.conta])).entries()];
    const resumo = contasH.map(([id, nome]) => `<div class="campo"><div><b>${esc(nome)}</b></div><div style="text-align:right">hoje ${linhaTaxa(estatisticas(x => x.contaId === id && x.t >= ini))}<br><small>7 dias</small> ${linhaTaxa(estatisticas(x => x.contaId === id && x.t >= sem))}</div></div>`).join('');
    const ult = [...historico].sort((a, b) => b.t - a.t).slice(0, 40).map(x => {
      const op = x.oponentes.map(o => `${esc(o.nick)} <small style="color:var(--mut)">nv ${o.nivel} · ${o.classe}${o.poder ? ' · ' + fmtN(o.poder) : ''}${o.servidor ? ' · ' + esc(o.servidor) : ''}</small>`).join('<br>') || '<small>—</small>';
      const cor = x.r === 'v' ? 'var(--ok)' : x.r === 'd' ? '#ff8a8f' : 'var(--mut)';
      return `<div class="mina"><i style="color:${cor};font-style:normal;font-weight:800">${x.r === 'v' ? 'V' : x.r === 'd' ? 'D' : '?'}</i><div><small style="color:var(--mut)">${new Date(x.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${x.tipo} · ${esc(x.conta)}${x.aliados && x.aliados.length ? ' + ' + x.aliados.map(esc).join(', ') : ''}</small><br>${op}</div></div>`;
    }).join('');
    return `<div class="rot">Taxa de vitória</div>${resumo || '<div class="vazio">Nenhuma luta registrada ainda — o histórico começa na próxima Arena/Coliseu.</div>'}
      ${ult ? `<div class="rot">Últimas lutas</div>${ult}<div class="linha" style="margin-top:8px"><button class="btn sec" data-limparhist>Apagar histórico</button></div>` : ''}`;
  }
  function blocoGloria() {
    return `<div class="card"><h3>Ajustes do Caminho da Glória</h3>
      <div class="campo"><div>Dificuldade${marca('gloriaDif')}<br><small style="color:var(--mut)">se a conta morrer antes do fim, baixe para o dia seguinte</small></div><select data-c="gloriaDif">${[[1, 'Normal'], [2, 'Pesadelo'], [3, 'Inferno']].map(([v2, n]) => `<option value="${v2}" ${(+vc('gloriaDif') || 2) === v2 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <p style="margin:6px 0 0"><small>Se o jogo oferecer, pula os pisos já vencidos. Depois luta até o piso 15 e pega só os prêmios grátis: não gasta diamantes.</small></p></div>`;
  }
  function blocoDiarias() {
    const v = String(vc('multiMapa') || 'auto');
    const op = (val, t) => `<option value="${val}" ${v === String(val) ? 'selected' : ''}>${esc(t)}</option>`;
    return barraConta() + `<div class="card"><h3>Multiplayer (Portal dos Heróis)</h3>
      <div class="campo"><div>Mapa${marca('multiMapa')}<br><small style="color:var(--mut)">a missão diária pede passar 1 vez; o automático pega o mais fácil liberado no seu nível</small></div><select data-c="multiMapa">${op('auto', 'Automático (mais fácil)')}${MAPAS_MULTI.map(([id, n, nv]) => op(id, n + ' · nv ' + nv + '+')).join('')}</select></div>
      <p style="margin:6px 0 0"><small>Entra sozinho, anda até cada monstro na ordem do jogo, luta no Auto, passa os portais, derrota o chefão final, pega o baú e volta ao castelo.</small></p></div>
      ${blocoGloria()}`;
  }
  function blocoMulti() {
    try { for (const f of document.querySelectorAll('iframe')) { const j = jogoSync(f); if (j && j.salas) { lerMapasDoJogo(j); break; } } } catch (_) {}
    const v = String(vc('multiRepetirMapa') || 'auto');
    const op = (val, t) => `<option value="${val}" ${v === String(val) ? 'selected' : ''}>${esc(t)}</option>`;
    return barraConta() + `<div class="card"><h3>O que fazer</h3>
      <div class="campo"><div>Mapa${marca('multiRepetirMapa')}<br><small style="color:var(--mut)">escolha o mapa do drop que você quer; mapas novos aparecem marcados como "novo"</small></div><select data-c="multiRepetirMapa">${op('auto', 'Automático (mais fácil)')}${listaMapasMulti().map(([id, n, nv]) => op(id, n + ' · nv ' + nv + '+')).join('')}</select></div>
      <div class="campo"><div>Quantas vezes${marca('multiVezes')}<br><small style="color:var(--mut)">0 = até acabarem as entradas do dia</small></div><input data-c="multiVezes" type="number" min="0" max="50" value="${+vc('multiVezes') || 0}" style="width:80px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>
      <p style="margin:6px 0 0"><small>Cada mapa gasta 1 entrada. A missão diária (Diárias) usa o mapa configurado lá; este botão é separado.</small></p></div>`;
  }
  function blocoArredores() {
    const v = String(vc('arredoresModo') || 'jogo');
    const op = (val, t) => `<option value="${val}" ${v === val ? 'selected' : ''}>${t}</option>`;
    return barraConta() + `<div class="card"><h3>Exploração</h3>
      <div class="campo"><div>Usar${marca('arredoresModo')}<br><small style="color:var(--mut)">o astrolábio só aparece depois de liberado na conta</small></div><select data-c="arredoresModo">${op('jogo', 'O que estiver no jogo')}${op('arqueologia', 'Arqueologia')}${op('astrolabio', 'Astrolábio')}</select></div>
      ${sw('arredoresMobs', 'Caçar os monstros do dia', 'depois da exploração: 1 chefão, 3 elite e 5 normais; sem chefão, completa com quaisquer até a meta')}
      <div class="campo"><div>Meta de monstros por dia${marca('arredoresMobsMeta')}<br><small style="color:var(--mut)">10 fecha o passe de batalha</small></div><input data-c="arredoresMobsMeta" type="number" min="0" max="30" value="${+vc('arredoresMobsMeta') || 10}" style="width:80px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div></div>`;
  }
  function blocoChefe() {
    const campo = (k, rot, sub, ph) => `<div class="campo"><div>${rot}${marca(k)}<br><small style="color:var(--mut)">${sub}</small></div><input data-c="${k}" value="${esc(vc(k) || '')}" placeholder="${ph}" style="width:120px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>`;
    return barraConta() + `<div class="card"><h3>Como lutar no chefão</h3>
      <div class="campo"><div>Modo de luta${marca('chefeModo')}</div><select data-c="chefeModo"><option value="auto" ${vc('chefeModo') !== 'rotacao' ? 'selected' : ''}>Auto do jogo</option><option value="rotacao" ${vc('chefeModo') === 'rotacao' ? 'selected' : ''}>Sequência de skills (sem Auto)</option></select></div>
      ${campo('chefeTeclas', 'Sequência no modo personagem', 'teclas do atalho na ordem: 1-5, Q, E, R, F, Z, X', 'z, 4, 1, 2, 3')}
      ${campo('chefeAntesDespertar', 'Antes de despertar', 'com o despertar cheio, usa estas teclas e depois desperta (espaço) para virar pet; vazio = desperta direto', '4')}
      ${campo('chefeTeclasPet', 'Sequência no modo pet', 'quando você vira o pet, usa esta (troca sozinho)', '1, 2, 3')}
      <p style="margin:6px 0 0"><small>A cada vez sua, usa a próxima tecla pronta da sequência e volta ao início no fim. Tecla em recarga é pulada.</small></p>
      ${sw('chefeRenascer', 'Ressuscitar na hora (diamantes vinculados)', 'igual a "Batalhar" + "não alertar mais" + OK: paga a ressurreição e volta direto para o chefão')}</div>`;
  }
  function blocoNatal() {
    const feitas = contasAbertas().map(k => `${esc(k.nome)}: ${idasHoje(k.id)}`).join(' · ');
    return barraConta() + `<div class="card"><h3>Idas por dia</h3>
      <div class="campo"><div>Quantas idas fazer hoje${marca('natalIdas')}<br><small style="color:var(--mut)">o prêmio vale em 2 idas por dia; depois disso a líder para de iniciar</small></div><input data-c="natalIdas" type="number" min="1" max="20" value="${esc(vc('natalIdas') || 2)}" style="width:70px"></div>
      <p style="margin:4px 0 0"><small>Feitas hoje (o dia vira às 5h): ${feitas || '—'}</small></p></div>`;
  }
  function blocoCampo() {
    return `<div class="card"><div class="campo"><div>Não atacar minhas contas<br><small style="color:var(--mut)">o bot nunca escolhe como alvo as contas abertas neste launcher, nem as que caíram e estão voltando · vale para todas as contas</small></div><label class="sw"><input type="checkbox" data-c="campoPoupar" ${cfg.campoPoupar !== false ? 'checked' : ''}><span></span></label></div><div class="campo"><div>Entrar mesmo sem entradas<br><small style="color:var(--mut)">com as entradas do dia zeradas ainda dá fama, mas não os prêmios do dia · vale também no piloto</small></div><label class="sw"><input type="checkbox" data-c="campoZerado" ${cfg.campoZerado !== false ? 'checked' : ''}><span></span></label></div></div>`;
  }
  function blocoFazenda() { return barraConta() + `<div class="card">${sw('fazendaCuidar', 'Cuidar da fazenda', 'tira os insetos, capina e cuida dos animais; nos amigos, também revive as plantas mortas')}${sw('fazendaAmigos', 'Passar na fazenda dos amigos', 'cuida, rega a árvore e colhe o que estiver maduro')}</div>`; }
  function blocoPlanos() {
    const op = (v, t) => `<option value="${v}" ${(vc('planosTipo') || 'medio') === v ? 'selected' : ''}>${t}</option>`;
    return barraConta() + `<div class="card"><h3>Tipo de plano</h3>
      <div class="campo"><div>Qual plano abrir${marca('planosTipo')}</div><select data-c="planosTipo">${op('atual', 'Atual (secundário)')}${op('baixo', 'Baixo')}${op('medio', 'Médio')}${op('grande', 'Grande')}</select></div>
      <p style="margin:4px 0 8px"><small>Atual: 1 olho, no 1º piso — sem transmissor nem chave.<br>Baixo e médio: 2 olhos (1º e 5º piso), 1 chave de ouro.<br>Grande: 3 olhos, 2 chaves de ouro pegas no transmissor secundário.</small></p>
      ${sw('protetor', 'Atacar as torres dos pisos', 'ligado: domina cada piso antes de seguir · desligado: passa direto')}
      ${sw('planosElite', 'Só continuar com Mina Elite no 1º piso', 'se for comum, exclui o plano e abre outro do mesmo tipo; no 2º estágio aceita elite ou comum')}
      ${sw('planosDominarAntes', 'Matar a torre antes de excluir', 'se não vencer a torre, o plano é mantido e o bot para')}
      <div class="campo"><div>Máximo de planos por busca${marca('planosMax')}<br><small style="color:var(--mut)">cada tentativa gasta uma coordenação</small></div><input data-c="planosMax" type="number" min="1" max="50" value="${+vc('planosMax') || 6}" style="width:80px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px"></div></div>`;
  }
  function desenharSecao() { if (!el.classList.contains('fechado')) renderizar(); }
  setInterval(() => { if (secao === 'contas' && !el.classList.contains('fechado')) renderizar(); }, 2000);

  function renderizar(soTopo = false) {
    const nomes = Object.fromEntries(SECOES);
    $('.tit').textContent = nomes[secao] || ''; $('.tit').style.textDecoration = DESLIGADAS.has(secao) ? 'line-through 2px #e5484d' : '';
    $('.sub').textContent = secao === 'notas' ? 'O que mudou no Vanguarda Launcher' : modosRodando().length ? 'Rodando: ' + modosRodando().map(m => m === 'piloto' ? 'Piloto automático' : (AUTOMACOES[m] || {}).titulo || m).join(' · ') : 'Nenhuma automação rodando';
    el.querySelectorAll('.rb[data-s]').forEach(b => { b.classList.toggle('sel', b.dataset.s === secao && !el.classList.contains('fechado')); b.classList.toggle('run', b.dataset.s === 'piloto' ? !!cfg.pilotoLigado : !!(AUTOMACOES[b.dataset.s] && rodandoModo(AUTOMACOES[b.dataset.s].modo))); });
    if (el.classList.contains('fechado') || soTopo) return;
    corpo.innerHTML = secao === 'piloto' ? renderPiloto() : secao === 'ganhos' ? renderGanhos() : AUTOMACOES[secao] ? renderAutomacao(secao) + (secao === 'pvp' ? blocoHistorico() : secao === 'chefao' ? blocoChefe() : secao === 'campo' ? (DESLIGADAS.has('campo') ? '' : blocoCampo()) : secao === 'fazenda' ? blocoFazenda() : secao === 'planos' ? blocoPlanos() : secao === 'natal' ? (DESLIGADAS.has('natal') ? '' : blocoNatal()) : secao === 'diarias' ? blocoDiarias() : secao === 'multi' ? blocoMulti() : secao === 'gloria' ? barraConta() + blocoGloria() : secao === 'arredores' ? blocoArredores() : '') : secao === 'contas' ? renderContas() : secao === 'minas' ? renderMinas() : secao === 'visual' ? renderVisual() : secao === 'notas' ? renderNotas() : renderConfig();
    if (secao === 'visual') { preencherMinis(); miniaturasSala(); }
    // dimensões reais das imagens (para o editor de visual)
    corpo.querySelectorAll('.img img').forEach(im => im.onload = () => { const s = im.parentElement.querySelector('small'); if (s && !s.dataset.ok) { s.dataset.ok = 1; s.textContent = im.naturalWidth + '×' + im.naturalHeight + ' · ' + s.textContent; } });
  }
  function desenhar() { renderizar(secao === 'config' || secao === 'visual' || secao === 'notas'); }
  function desenharMinas() { if (secao === 'minas' && !el.classList.contains('fechado')) renderizar(); }
  setInterval(desenharMinas, 1000);
  setInterval(() => { if (secao === 'minas') atualizarMinas(); }, 120000);

  corpo.addEventListener('click', async e => {
    const b = e.target.closest('[data-piloto],[data-ganhos],[data-iniciar],[data-parar],[data-minas],[data-coletar],[data-limparhist],[data-listar],[data-recarregar],[data-remover],[data-trocar],[data-pasta],[data-fcastelo],[data-fsala],[data-fbatalha],[data-resetconta]'); if (!b) return;
    const recarregar = () => { for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow.location.reload(); } catch (_) {} } };
    if (b.dataset.ganhos) { diasGanhos = +b.dataset.ganhos; renderizar(); return; }
    if (b.dataset.piloto) { ligarPiloto(b.dataset.piloto === '1'); toast(cfg.pilotoLigado ? 'Piloto automático ligado.' : 'Piloto automático desligado.'); renderizar(); return; }
    if (b.dataset.fcastelo) {
      const v = b.dataset.fcastelo;
      const nomes = Object.fromEntries(TEMAS_CASTELO);
      if (v === 'proprio' && (!(APP.temas() || {})['castelo:proprio'] || VIS.castelo === 'proprio')) {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
        inp.onchange = async () => { const f = inp.files[0]; if (!f) return;
          const bmp = await createImageBitmap(f); if (bmp.width !== 1596 || bmp.height !== 1009) toast(`Atenção: sua imagem tem ${bmp.width}×${bmp.height}; o ideal é 1596×1009 (ela foi esticada).`);
          await APP.salvarTema('castelo:proprio', f.name, new Uint8Array(await f.arrayBuffer()));
          for (const k of [...cacheCastelo.keys()]) if (k.startsWith('proprio')) cacheCastelo.delete(k); miniCache.delete('proprio'); versaoProprio++;
          await definirVisual('castelo', 'proprio'); toast('Castelo com a sua imagem.'); renderizar(); };
        inp.click(); return;
      }
      await definirVisual('castelo', v); toast('Castelo: ' + nomes[v] + '.'); renderizar(); return;
    }
    if (b.dataset.fsala !== undefined) {
      const v = b.dataset.fsala, valor = /^\d+$/.test(v) ? +v : v;
      if (v === 'proprio' && (!(APP.temas() || {})['sala:proprio'] || VIS.sala === 'proprio')) {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
        inp.onchange = async () => { const f = inp.files[0]; if (!f) return;
          await APP.salvarTema('sala:proprio', f.name, new Uint8Array(await f.arrayBuffer())); versaoSala++;
          await definirVisual('sala', 'proprio'); toast('Sala de espera com a sua imagem.'); renderizar(); };
        inp.click(); return;
      }
      await definirVisual('sala', valor); toast(!valor ? 'Sala de espera com o fundo original.' : 'Sala de espera: ' + (v === 'proprio' ? 'sua imagem' : v === 'arena' ? 'Arena' : v === 'coliseu' ? 'Coliseu' : TEMAS_SALA[v] ? TEMAS_SALA[v][0] : 'Cenário ' + v) + '.'); renderizar(); return;
    }
    if (b.dataset.fbatalha !== undefined) { const n = +b.dataset.fbatalha; await definirVisual('batalha', n); toast(n ? 'Cenário ' + n + ' nas batalhas.' : 'Batalhas com o fundo original.'); renderizar(); return; }
    if ('pasta' in b.dataset) { APP && APP.abrirPastaTemas(); return; }
    if (b.dataset.iniciar) { await iniciar(b.dataset.iniciar); toast('Iniciado: ' + AUTOMACOES[secao].titulo); }
    else if ('parar' in b.dataset) { const m = b.dataset.parar || null; parar(m); toast(m ? 'Parado: ' + ((AUTOMACOES[m] || {}).titulo || m) : 'Parado.'); }
    else if ('minas' in b.dataset) atualizarMinas();
    else if ('limparhist' in b.dataset) { if (b.dataset.conf) { historico = []; salvarHist(); toast('Histórico apagado.'); renderizar(); } else { b.dataset.conf = 1; b.textContent = 'Clique de novo para confirmar'; } }
    else if ('coletar' in b.dataset) { b.textContent = 'Coletando…'; coletarMinas(false); }
    else if ('listar' in b.dataset) listarImagens();
    else if ('recarregar' in b.dataset) { for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow.location.reload(); } catch (_) {} } }
    else if (b.dataset.remover) { await APP.removerTema(b.dataset.remover); renderizar(); toast('Troca removida. Recarregue as abas.'); }
    else if (b.dataset.trocar) trocarImagem(b.dataset.trocar);
    else if (b.dataset.resetconta) { delete cfg.porConta[+b.dataset.resetconta]; salvarCfg(); toast('Conta voltou ao padrão.'); renderizar(); }
  });
  corpo.addEventListener('change', e => {
    if (e.target.dataset && e.target.dataset.todas) {
      const modo = e.target.dataset.todas; cfg.excluidas = cfg.excluidas || {}; cfg.excluidas[modo] = e.target.checked ? [] : contasAbertas().map(x => x.id); salvarCfg(); renderizar(); return;
    }
    if (e.target.dataset && e.target.dataset.conta) {
      const modo = e.target.dataset.modo, id = +e.target.dataset.conta;
      cfg.excluidas = cfg.excluidas || {}; const ex = new Set(cfg.excluidas[modo] || []);
      if (e.target.checked) ex.delete(id); else ex.add(id);
      cfg.excluidas[modo] = [...ex]; salvarCfg(); renderizar(); return;
    }
    if (e.target.dataset && 'editconta' in e.target.dataset) { editConta = e.target.value === '' ? null : +e.target.value; renderizar(); return; }
    const k = e.target.dataset.c; if (!k) return;
    const v = e.target.value; const val = e.target.type === 'checkbox' ? e.target.checked : e.target.tagName === 'INPUT' ? v : (v !== '' && !isNaN(+v) ? +v : v);
    if (editConta != null && POR_CONTA.has(k)) {
      const p = cfg.porConta[editConta] = cfg.porConta[editConta] || {}; p[k] = val;
      salvarCfg(); toast('Salvo só para esta conta.'); renderizar(); return;
    }
    if (k === 'fps') { definirFps(val); return; }
    if (k === 'qualidadeCel') { cfg.qualidadeCel = val; if (val === 'auto') { cfg.qualidadeAuto = 'alta'; Object.assign(medida, { l: [], base: 0, espera: 0, parou: false }); } for (const f of document.querySelectorAll('iframe')) f.__lrNit = null; salvarCfg(); cuidarQualidade(); toast('Qualidade do desenho salva.'); return; }
    if (k === 'atualizarAoAbrir' && !val && APP && APP.autoAtualizar) APP.autoAtualizar(false);   // desliga também o modo antigo
    cfg[k] = val;
    salvarCfg(); aplicarVelocidade(); toast(POR_CONTA.has(k) ? 'Padrão salvo (contas com ajuste próprio não mudam).' : 'Configuração salva.');
  });

  // lista de campanhas para a configuração
  (async () => {
    for (let i = 0; i < 40 && !window.__lrCampanhas; i++) {
      const cs = await contas(); const j = cs[0] && cs[0].jogo;
      if (j) window.__lrCampanhas = [...j.salas.campanhas.porId.values()].filter(t => +t.Types === 0 && +t.SonTypes === 0 && +t.Capacity === 1 && +t.CampaignId < 2000);
      else await dorme(3000);
    }
  })();

  // =====================================================================
  // Progresso de títulos: janelinha que aparece na sala da Arena/Coliseu e no Campo de Batalha. Quem conta é o servidor:
  // a lista de títulos (a mesma da janela Títulos do jogo) traz o progresso de cada um. Tipo 2 = vitórias (1,N = Coliseu 1v1;
  // 4,N ou só N = Arena); tipo 3 = adversários derrotados no Campo de Batalha.
  // =====================================================================
  const TIT_GRUPOS = { coliseu: ['Coliseu 1v1', 'vitórias'], arena: ['Arena', 'vitórias'], campo: ['Campo de Batalha', 'derrotados'] };
  function grupoDoTitulo(x) {
    const p = String(x.Para == null ? '' : x.Para), tipo = +x.CondtionType;
    if (tipo === 3) return 'campo';
    if (tipo !== 2) return null;
    const v = p.split(','); return v.length < 2 || v[0] === '4' ? 'arena' : v[0] === '1' ? 'coliseu' : null;
  }
  function progressoTitulo(j, grupo) {
    const tab = j.dados.tabelas.get('AppellInfo'), meus = j.jogador.titulos; if (!tab || !meus) return null;
    const lista = [];
    for (const k in tab) {
      const x = tab[k]; if (grupoDoTitulo(x) !== grupo) continue;
      const e = meus.get(+x.TemplateId); lista.push({ nome: x.Title, meta: parseInt(String(x.Para).split(',').pop(), 10) || 0, tem: !!(e && e.isGet), n: e ? parseInt(String(e.progress || '0').split('|')[0].split(',').pop(), 10) || 0 : 0 });
    }
    if (!lista.length) return null;
    const faltam = lista.filter(x => !x.tem).sort((a, b) => a.meta - b.meta), maior = Math.max(...lista.map(x => x.n));
    if (!faltam.length) return { fim: true, n: maior, total: lista.length };
    const meta = faltam[0].meta, prox = faltam.filter(x => x.meta === meta);
    const n = Math.max(...prox.map(x => x.n)) || maior;
    return { n, meta, nome: prox.map(x => x.nome).join(' / '), falta: Math.max(0, meta - n), pct: Math.min(100, n / meta * 100), feitos: lista.length - faltam.length, total: lista.length };
  }
  function ondeTitulo(j) {
    const cn = j.cena; if (!cn || !cn.raiz) return null;
    if (cn.raiz.name === 'sala' && cn.pvp) return cn.sala && (cn.sala.capacity | 0) === 1 ? 'coliseu' : 'arena';
    return estaNoCampo(cn) ? 'campo' : null;
  }
  // pede a lista ao servidor (o mesmo pedido da janela Títulos): ao entrar e, parado lá, no máximo 1 vez por minuto
  function pedirTitulos(f, j, onde) {
    const m = f.__lrTit || (f.__lrTit = { onde: null, em: 0 }), agora = Date.now();
    const chegou = m.onde !== onde || m.jogo !== j; m.onde = onde; m.jogo = j; if (!onde) return; if (chegou) m.falta = true;
    if (agora - m.em < (m.falta ? 15000 : 60000)) return;
    m.em = agora; m.falta = false;
    if (!j.dados.tabelas.get('AppellInfo') && j.dados.tabela) j.dados.tabela('AppellInfo').catch(() => {});
    try { j.socket.enviar(8597, new (j.Escritor)().int(1, 0).bool(2, true).fim()); } catch (_) {}
  }
  const caixaTit = document.createElement('div'); caixaTit.id = 'lr-titulos'; caixaTit.classList.toggle('cel', NO_CELULAR); caixaTit.style.display = 'none';
  {
    const e = document.createElement('style'); e.textContent = `#lr-titulos{position:fixed;z-index:99990;width:236px;box-sizing:border-box;padding:7px 10px 9px;border-radius:9px;background:rgba(18,15,10,.88);border:1px solid rgba(216,178,90,.45);color:#eee4cf;font:12px/1.35 "Segoe UI",Arial,sans-serif;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
#lr-titulos.pega{cursor:grabbing}#lr-titulos .tl+.tl{margin-top:8px;padding-top:7px;border-top:1px solid rgba(216,178,90,.22)}#lr-titulos .tc{display:flex;gap:6px;align-items:center;color:#d8b25a;font-weight:700}#lr-titulos .tc span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#lr-titulos button{all:unset;cursor:pointer;width:26px;height:22px;margin:-3px -5px -3px 0;text-align:center;font-size:15px;line-height:20px;color:#d8b25a}#lr-titulos .tb{height:9px;margin:4px 0;border-radius:5px;background:rgba(255,255,255,.13);overflow:hidden}#lr-titulos .tb i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,#b8862f,#ffd873)}
#lr-titulos .tn{display:flex;justify-content:space-between;gap:6px}#lr-titulos b{color:#fff}#lr-titulos.mini .td{display:none}#lr-titulos.mini{width:190px}
#lr-titulos.cel{font-size:clamp(8px,2.2vmin,12px);width:19em;padding:.5em .7em .6em;border-radius:.7em}#lr-titulos.cel.mini{width:15em}#lr-titulos.cel .tl+.tl{margin-top:.5em;padding-top:.45em}#lr-titulos.cel .tb{height:.65em;margin:.3em 0}#lr-titulos.cel button{position:relative;width:2em;height:1.7em;margin:-.2em -.4em -.2em 0;font-size:1.2em;line-height:1.6em}#lr-titulos.cel button::after{content:'';position:absolute;inset:-9px -9px -7px -14px}`; document.head.appendChild(e);
    document.body.appendChild(caixaTit);
    let pega = null, moveu = false;
    caixaTit.addEventListener('pointerdown', ev => { if (ev.target.closest('button')) return; const b = caixaTit.getBoundingClientRect(); pega = { x: ev.clientX, y: ev.clientY, dx: ev.clientX - b.left, dy: ev.clientY - b.top }; moveu = false; caixaTit.classList.add('pega'); try { caixaTit.setPointerCapture(ev.pointerId); } catch (_) {} ev.preventDefault(); });
    caixaTit.addEventListener('pointermove', ev => { if (!pega) return; if (!moveu && Math.hypot(ev.clientX - pega.x, ev.clientY - pega.y) < 5) return; moveu = true; const l = innerWidth - caixaTit.offsetWidth, a = innerHeight - caixaTit.offsetHeight; cfg.tituloPos = { x: cl((ev.clientX - pega.dx) / Math.max(1, l)), y: cl((ev.clientY - pega.dy) / Math.max(1, a)) }; lugarTitulos(); });
    const solta = () => { if (pega && moveu) salvarCfg(); pega = null; caixaTit.classList.remove('pega'); };
    caixaTit.addEventListener('pointerup', solta); caixaTit.addEventListener('pointercancel', solta);
    caixaTit.addEventListener('click', ev => { if (!ev.target.closest('button')) return; cfg.tituloMini = !cfg.tituloMini; salvarCfg(); caixaTit.dataset.h = ''; mostrarTitulos(); });
    addEventListener('resize', () => lugarTitulos());
  }
  // guarda a posição em proporção da tela: continua visível se a janela mudar de tamanho ou o celular girar
  function lugarTitulos() {
    if (caixaTit.style.display === 'none') return;
    const l = Math.max(0, innerWidth - caixaTit.offsetWidth), a = Math.max(0, innerHeight - caixaTit.offsetHeight); let x, y;
    if (cfg.tituloPos) { x = cfg.tituloPos.x * l; y = cfg.tituloPos.y * a; }
    else { const f = [...document.querySelectorAll('iframe')].find(q => q.offsetWidth > 0), b = f ? f.getBoundingClientRect() : { left: 0, top: 0, height: innerHeight }; x = b.left + 12; y = b.top + b.height * .3; }
    caixaTit.style.left = Math.round(Math.min(l, Math.max(0, x))) + 'px'; caixaTit.style.top = Math.round(Math.min(a, Math.max(0, y))) + 'px';
  }
  function mostrarTitulos() {
    const linhas = [], num = n => n.toLocaleString('pt-BR');
    if (cfg.progressoTitulo !== false) for (const f of document.querySelectorAll('iframe')) {
      if (!(f.offsetWidth > 0)) continue;   // só a conta que está na tela (ou todas, em Dividir)
      try {
        const j = jogoSync(f); if (!j || !j.jogador || !j.dados) continue;
        const onde = ondeTitulo(j); pedirTitulos(f, j, onde); if (!onde) continue;
        linhas.push([onde, j.jogador.apelido || '', progressoTitulo(j, onde)]);
      } catch (_) {}
    }
    if (!linhas.length) { if (caixaTit.style.display !== 'none') caixaTit.style.display = 'none'; return; }
    const h = linhas.map(([onde, nome, p], i) => {
      const [lugar, un] = TIT_GRUPOS[onde];
      const cab = `<div class="tc"><span>${lugar}${linhas.length > 1 && nome ? ' · ' + esc(nome) : ''}</span>${i ? '' : `<button title="${cfg.tituloMini ? 'Abrir' : 'Encolher'}">${cfg.tituloMini ? '+' : '–'}</button>`}</div>`;
      if (!p) return `<div class="tl">${cab}<div>Buscando seus títulos…</div></div>`;
      if (p.fim) return `<div class="tl">${cab}<div>Todos os ${p.total} títulos conquistados ✔</div></div>`;
      return `<div class="tl">${cab}<div class="td">Próximo título: <b>${esc(p.nome)}</b></div><div class="tb"><i style="width:${p.pct.toFixed(1)}%"></i></div><div class="tn"><span><b>${num(p.n)}</b> / ${num(p.meta)}</span><span>faltam <b>${num(p.falta)}</b></span></div><div class="td">${un} · títulos: ${p.feitos} de ${p.total}</div></div>`;
    }).join('');
    const abriu = caixaTit.style.display === 'none'; caixaTit.classList.toggle('mini', !!cfg.tituloMini);
    if (caixaTit.dataset.h !== h) { caixaTit.innerHTML = h; caixaTit.dataset.h = h; }   // só mexe na tela quando algum número muda
    if (abriu) caixaTit.style.display = ''; if (!caixaTit.classList.contains('pega')) lugarTitulos();
  }
  setInterval(mostrarTitulos, 1000);

  window.__painelLR = { iniciar, parar, castelo, contas, estado, abrir, mostrar: () => abrir(secao) };
  renderizar();
  atualizarAoAbrir();
})();
