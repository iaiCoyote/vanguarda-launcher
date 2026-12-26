// Coyote Launcher — painel de automação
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
      if (!v.empacotado) return w.eval(`import('${v.base}${caminho}')`);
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
      let porJanela = v.janelas.get(w); if (!porJanela) { porJanela = {}; v.janelas.set(w, porJanela); }
      if (!porJanela[caminho]) {
        porJanela[caminho] = (async () => {
          const mod = await w.eval(`import('${v.base}c/${info.chunk}')`);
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
    return lista;
  }
  // contas logadas conhecidas (atualizado em segundo plano; abas recarregadas entram sozinhas)
  const vistas = new Map();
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
      let agora = `Coyote Launcher · ${h}\nAutomações: ${modosRodando().join(', ') || 'nenhuma'}\n\n`;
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
      const w = c.frame.contentWindow; if (!w || !!w.__lrLeve === !!sim) return;
      if (sim && (cc(c, 'memoriaEquipe') === false || document.querySelectorAll('iframe').length < 3)) return;
      if (sim) { 
        const ld = w.Laya && w.Laya.loader; w.__lrLeve = { meia: w.__meia, teto: w.__tetoCacheMB, fila: ld && ld.maxLoader }; w.__meia = true; w.__tetoCacheMB = 160;
        if (ld && ld.maxLoader > 4) ld.maxLoader = 4;   // 12 desenhos por vez em cada aba estouravam a RAM no começo da luta
        // solta a pré-carga da luta, que o jogo guarda em qualidade cheia (como ele mesmo faz com a aba escondida)
        const pre = j._preCarga; if (pre && pre.segurados) { for (const s of pre.segurados.values()) j.cache.soltar(s); pre.segurados.clear(); }
      }
      else { if (w.Laya && w.Laya.loader && w.__lrLeve.fila) w.Laya.loader.maxLoader = w.__lrLeve.fila; w.__meia = w.__lrLeve.meia; w.__tetoCacheMB = w.__lrLeve.teto; w.__lrLeve = null; }
      if (j.cache && j.cache.limpar) j.cache.limpar();   // solta só o que não está em uso
    } catch (_) {}
  }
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
  async function loopPvp(c, ativo) {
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
  const cfg = Object.assign({ campanha: 1101, fps: 60, lutaRapida: false, protetor: false, autoLuta: true, chefeModo: 'auto', chefeTeclas: '', chefeTeclasPet: '', chefeAntesDespertar: '4', chefeRenascer: false, estiloCritico: 'vermelho', danoNormalClassico: false, contribuicaoOuro: 0, particulas: true, dividirPvp: true, memoriaEquipe: true, reconectar: true, aberturaPvp: true, aberturaTeclas: 'z, 4', planosTipo: 'medio', planosElite: true, natalIdas: 2, pvpUmaPorVez: true, multiMapa: 'auto', multiRepetirMapa: 'auto', multiVezes: 0, fazendaAmigos: true, fazendaCuidar: true, pvpAuto: false, planosDominarAntes: true, planosMax: 6, arredoresModo: 'astrolabio', pilotoLigado: false, arredoresMobs: true, arredoresMobsMeta: 10 },
    JSON.parse(localStorage.getItem('painelLR_cfg') || '{}'));
  const salvarCfg = () => localStorage.setItem('painelLR_cfg', JSON.stringify(cfg));
  // Configurações por conta: cada conta pode sobrescrever estas chaves; o que não tiver valor próprio usa o padrão (cfg).
  const POR_CONTA = new Set(['campanha', 'protetor', 'autoLuta', 'chefeModo', 'chefeTeclas', 'chefeTeclasPet', 'chefeAntesDespertar', 'chefeRenascer', 'contribuicaoOuro', 'aberturaPvp', 'aberturaTeclas', 'planosTipo', 'planosElite', 'planosDominarAntes', 'planosMax', 'fazendaAmigos', 'fazendaCuidar', 'fps', 'reconectar', 'dividirPvp', 'pvpAuto', 'natalIdas', 'multiMapa', 'multiRepetirMapa', 'multiVezes', 'arredoresModo', 'arredoresMobs', 'arredoresMobsMeta']);
  cfg.porConta = cfg.porConta || {};
  const idDe = c => c == null ? null : typeof c === 'object' ? (c.id != null ? c.id : c.jogador && c.jogador.id) : c;
  function cc(c, k) {   // valor da configuração k para a conta c (objeto conta, jogo ou id)
    const id = idDe(c); const p = id != null && cfg.porConta[id];
    return p && POR_CONTA.has(k) && Object.prototype.hasOwnProperty.call(p, k) ? p[k] : cfg[k];
  }
  let editConta = null;   // conta sendo editada no painel (null = padrão para todas)
  async function modMopup(j, frame) {
    const w = frame.contentWindow;
    if (!frame.__mopMod) frame.__mopMod = await lrMod(w, 'ui/janelas/mopup.js');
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
  const FPS_EXTRAS = [25, 45, 60, 90, 120];   // máximo 120
  const fpsDe = id => Math.min(120, Math.max(25, +cc(id, 'fps') || 60));
  const idDoFrame = f => { try { const j = jogoSync(f); return j && j.jogador ? j.jogador.id : null; } catch (_) { return null; } };
  async function modFps(frame) {
    const w = frame.contentWindow;
    if (!frame.__fpsMod) frame.__fpsMod = await lrMod(w, 'app/fps.js');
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
        if (cfg.lutaRapida) { const j = jogoSync(f); if (j && cena(j) === 'batalha') m.travarVelocidadeLuta(false); }
      } catch (_) {}
    }
  }
  // escolher um FPS em qualquer lugar vale para todas as contas (depois dá para ajustar uma só nas Configurações)
  function definirFps(n) {
    n = Math.min(120, Math.max(25, +n || 60)); cfg.fps = n;
    for (const id of Object.keys(cfg.porConta)) if (cfg.porConta[id]) delete cfg.porConta[id].fps;
    salvarCfg(); aplicarVelocidade(); pintarFps(); renderizar(); toast('FPS do jogo: ' + n + ', em todas as contas.');
  }
  const contaVisivel = () => { const f = [...document.querySelectorAll('iframe')].find(x => x.offsetWidth > 0); return f ? idDoFrame(f) : null; };
  function pintarFps() {   // o menu do jogo só oferece 25/45/60: mostra as opções do launcher e marca a que vale
    const seg = document.querySelector('#lr-lado .fpsl .lr-seg'); if (!seg) return;
    const atual = fpsDe(contaVisivel()); if (seg.dataset.coyote === String(atual)) return;
    seg.dataset.coyote = atual; const l = (parseFloat(seg.style.width) - 6) / FPS_EXTRAS.length;
    seg.innerHTML = FPS_EXTRAS.map((n, i) => '<div class="op' + (n === atual ? ' on' : '') + '" data-n="fps" data-v="' + n + '" style="left:' + Math.floor(3 + i * l) + 'px;top:3px;width:' + Math.floor(l) + 'px;height:38px;line-height:38px;text-align:center;font-size:13px">' + n + '</div>').join('');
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
        if (lutaDeCampo(j) && !campoLigado(idc)) {                  // Campo de Batalha sem o bot iniciado: a luta é toda do jogador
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
  let VIS = Object.assign({ castelo: 'padrao', batalha: 0 }, lerVisual());
  async function definirVisual(chave, valor) {
    VIS[chave] = valor;
    if (APP && APP.definirVisual) await APP.definirVisual(chave, valor); else localStorage.painelLR_vis = JSON.stringify(VIS);
    aplicarVisual();
  }
  // copia a imagem para dentro da textura (mesmo tamanho/posição da original)
  function gravarTextura(tex, fonte) {
    const bm = tex.bitmap; if (!bm || !bm.width) return false;
    const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
    const ox = Math.round((tex.uv ? tex.uv[0] : 0) * bm.width), oy = Math.round((tex.uv ? tex.uv[1] : 0) * bm.height);
    c.getContext('2d').drawImage(fonte, ox, oy, tex.width || bm.width, tex.height || bm.height);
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
  let aplicando = false, versaoProprio = 0;
  async function aplicarVisual() {
    if (aplicando) return; aplicando = true;
    try {
      for (const f of document.querySelectorAll('iframe')) {
        const j = jogoSync(f); const w = f.contentWindow; if (!j || !w || !w.Laya) continue;
        // castelo
        try {
          const sim = j.fabrica && j.fabrica.simbolo && j.fabrica.simbolo('asset.castle.InnerCityBgAsset1');
          const tex = sim && sim.texturas && sim.texturas[0]; const bm = tex && tex.bitmap;
          const alvo = VIS.castelo || 'padrao'; const chave = alvo === 'proprio' ? 'proprio#' + versaoProprio : alvo;
          if (bm && bm.width && (bm.__lr || 'padrao') !== chave) {
            const fonte = await fonteCastelo(alvo).catch(() => null);
            if (fonte && gravarTextura(tex, fonte)) bm.__lr = chave;
          }
          // partículas do tema (só na cena do castelo)
          const cn = j.cena; const tipo = cfg.particulas !== false && PARTICULAS[alvo];
          if (cn && cn.raiz && cn.raiz.name === 'castelo' && cn.mapa) { if (tipo) ligarParticulas(w, cn, tipo); else desligarParticulas(cn); }
        } catch (e) { console.warn('[painelLR] visual castelo', e); }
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
      await mod.concluirJa(j); await dorme(2500);
      const depois = prog();
      if (antes != null && depois != null && depois <= antes) { if (++semAvanco >= 2) throw new Error('não avançou (sem diamantes ou ciclos do dia esgotados?)'); }
      else semAvanco = 0;
      if (antes == null && i >= 4) return;   // sem a lista do jogo: faz 5 como antes
    }
  }
  // Guilda: contribuição de ouro (valor nas Configurações; 0 = não contribui), bênção 2×, entrar no eremitério
  async function etapaGuilda(c) {
    const j = c.jogo; const g = j.guilda;
    if (!temGuilda(j)) throw new Error('sem guilda');
    const doar = Math.max(0, Math.floor(+String(cc(c, 'contribuicaoOuro') || 0).replace(/\D/g, '') || 0));
    if (doar > 0 && !(g.todayOffer > 0) && (j.jogador.ouro || 0) >= doar) { g.contribuir(doar, 0); await dorme(2000); }   // 5144 {1: ouro, 2: 0}
    for (let i = 0; i < 2; i++) {                 // bênção (gravado): 5145 {1:1,2:1} e depois coletar o item do altar
      g.isBlessing = true; j.socket.enviar(5145, new (j.Escritor)().int(1, 1).int(2, 1).fim()); await dorme(1200);
      g.coletarAltar(); await dorme(1500);
    }
    j.eremiterio.entrar(); await esperaCena(j, 'campanha', 10000); await dorme(6000);
    await irCastelo(j);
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


  // Caminho da Glória (gravado): 9624 op0 pedir dados → op8 tipo 0 → op1 lutar(dificuldade) → luta → op8 tipo 1
  async function etapaGloria(c) {
    const j = c.jogo; const g = j._caminhoGloria;
    g.requestData(1); await dorme(1500);
    g.opTag(0); await dorme(1000);
    const dif = (g.model && g.model.difficulty) || 2;
    g.fight(dif);
    if (!await esperaCena(j, 'batalha', 15000)) throw new Error('luta não começou');
    await esperaCena(j, ['castelo', 'ceu'], 300000);
    g.opTag(1); await dorme(1000);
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
            await B.pisarEm(alvo);
            if (await esperaCena(j, 'batalha', 10000)) { await B.depoisDaLuta(); feito = true; }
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
      ['Missões de ciclo', 'ciclo', () => true, etapaCiclo, [56]],
      ['Labirinto', 'labirinto', () => !!j.torre && (j.torre.info(0).maxIndex | 0) > 0, c2 => etapaTorre(c2, 0), [23]],
      ['Abismo', 'abismo', () => !!j.torre && (j.torre.info(1).maxIndex | 0) > 0, c2 => etapaTorre(c2, 1)],
      ['Guilda (contribuição, bênção, eremitério)', 'guilda', () => temGuilda(j), etapaGuilda, [12, 59]],
      ['Campanha da guilda', 'campGuilda', () => temGuilda(j), etapaCampanhaGuilda],
      ['Multiplayer (Portal dos Heróis)', 'multi', () => (j.jogador.nivel | 0) >= 20 && !!j.salas, etapaMultiplayer, [5]],
      ['Caminho da Glória', 'gloria', () => !!j._caminhoGloria, etapaGloria, [19]],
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
      try { await fn(c, ativo); if (chave) marcarHoje(c, chave); it.est = 'ok'; it.msg = 'feito em ' + Math.max(1, Math.round((Date.now() - t0) / 1000)) + 's'; console.info('[painelLR]', c.nome, it.nome, 'ok'); }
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
    const livre = c => c && (!c.eventId || PASSAVEIS.includes(tipoEv(c)));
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
        if (!await umPasso(px, py)) { if (cena() === 'batalha') { log('luta no caminho'); await depoisDaLuta(); } return false; }
      }
      await chegar();
      return true;
    }
    async function depoisDaLuta() {
      await esperarCena('planos', 300000);
      // a carta do prêmio aparece logo depois da volta; espera ela (até 1,5 s) em vez de 2 s fixos
      for (let i = 0; i < 30 && !([...j.janelas.keys()].includes('planos:evento')); i++) await dorme(50);
      if ([...j.janelas.keys()].includes('planos:evento')) { P.enviarPlanos(j, P.OP.CARTA, [2, 1]); for (let i = 0; i < 25 && [...j.janelas.keys()].includes('planos:evento'); i++) await dorme(60); await dorme(250); try { j._fecharJanela('planos:evento'); } catch (_) {} }
      else await dorme(300);
    }
    async function irPor(pontos) { if (!pontos.length) return true; const [x, y] = pontos[pontos.length - 1]; return passo(x, y); }
    async function pisarEm(c) { if (TORRES.includes(tipoEv(c))) lutouTorre = true; return passo(c.x, c.y, true); }

    // Explora até achar um evento dos tipos pedidos; evita julgamentos.
    let julgamentosLutados = 0; const varridos = new Map();
    async function explorarAte(tipos, limiteEnergia = 300, preferir = null, opcoes = {}) {
      const e0 = pm.energyLeft;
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
          if (!desconhecidos) continue;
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
          await pisarEm(js[0].c); if (await esperarCena('batalha', 8000)) { if (eraJulgamento) julgamentosLutados++; await depoisDaLuta(); }
          if (opcoes.pararNoJulgamento && julgamentosLutados) return js[0].c;
          if (opcoes.parar && opcoes.parar()) return js[0].c;
          continue;
        }
        if (e0 - pm.energyLeft > limiteEnergia) throw new Error('limite de energia do piso atingido');
        await passo(melhor.x, melhor.y);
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
    async function dominar() {
      const id = W().layerId;
      if (await pisoMeu(id)) return true;
      for (let t = 0; t < 3; t++) {
        lutouTorre = false; log('procurando a torre do piso');
        const alvo = await explorarAte(TORRES, 400, null, { semTesouros: true, parar: () => lutouTorre });
        if (!lutouTorre && alvo) await pisarEm(alvo);
        if (await esperarCena('batalha', 3000)) await depoisDaLuta();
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

    return { completar, subirAte, layout, nPisosDe, TIPOS_PLANO, abrirPlano, irCamada, usarTransmissor, pegarChave, lista, abrirPlanoMedio, piso1, excluir, buscarElite, entrar, sair, explorarAte, bfs, W, grade, tipoEv, nomeEv, pisarEm, depoisDaLuta, log, julgamentos: () => julgamentosLutados };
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

  // ---------- Campo de Batalha (Coyote) ----------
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
  const campoPode = c => { try { return (!!c.jogo.chefeMundial.campoAberto() || c.jogo.chefeMundial.estadosPvp.get(4701) === 0 || !!c.jogo.chefeMundial.pvpWarIsOpen) && ((c.jogo.jogador.warFieldCount | 0) > 0 || estaNoCampo(c.jogo.cena)); } catch (_) { return false; } };
  // inimigos livres: do outro time, online, vivos e fora de luta (as suas outras contas ficam de fora)
  function campoAlvos(ev, eu, evitar) {
    const l = []; if (!ev.exercitos) return l;
    for (const a of ev.exercitos.porUser.values()) {
      if (!a || a === eu || a.destroyed || a.ehAmigo || a.lutando || campoMorto(a) || !a.ficha || !a.ficha.online) continue;
      const id = a.ficha.playerId; if (vistas.has(id) || (evitar.get(id) || 0) > Date.now()) continue;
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
        try { const cn = c.jogo.cena; if (cena(c.jogo) === 'batalha' && lutaDeCampo(c.jogo) && cn.auto) cn.definirAuto(false); } catch (_) {}   // parou no meio da luta: devolve o controle
      }
    }
  }
  async function cacarNoCampo(c, ativo) {
    let j = c.jogo, entrou = false, tentativas = 0, ultEntrada = 0, alvo = null, desde = 0, ultAndar = 0, lutas = 0, emLuta = false, estranho = 0; const evitar = new Map();
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
        const cn = j.cena;
        if (cena(j) === 'batalha') {
          if (!emLuta) { emLuta = true; if (lutaDeCampo(j)) { lutas++; placar(c).v = lutas; } }
          alvo = null; status(c, `Campo de batalha: lutando (${lutas} luta${lutas === 1 ? '' : 's'})`); await dorme(1500); continue;
        }
        emLuta = false;
        if (estaNoCampo(cn)) {
          entrou = true; estranho = 0; tentativas = 0; const ev = cn.evento, eu = cn.proprio;
          if (ev && ev.relatorio) { status(c, `Campo de batalha encerrado · ${lutas} lutas`); await dorme(12000); if (estaNoCampo(j.cena)) await irCastelo(j); break; }
          if (!ev || !ev.exercitos || !eu) { status(c, 'Campo de batalha: carregando o mapa'); await dorme(1000); continue; }
          const pts = ev.info ? ` · ${ev.info.score | 0} pontos · ${ev.info.hitCount | 0} abates` : '';
          if (campoMorto(eu)) {
            alvo = null; const falta = Math.max(0, Math.round(((eu.riverTime | 0) - (eu.riverInicio ? Date.now() - eu.riverInicio : 0)) / 1000));
            status(c, `Campo de batalha: esperando renascer${falta ? ' (' + falta + 's)' : ''}${pts}`); await dorme(1000); continue;
          }
          if (eu.lutando) { await dorme(700); continue; }
          if (alvo) {
            const a = alvo.a, vale = !a.destroyed && !a.lutando && !campoMorto(a) && a.ficha.online;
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
        try { j.chefeMundial.pedirEstados && j.chefeMundial.pedirEstados(); } catch (_) {}
        const id = await campoAbertoId(j, tentativas);
        if (!id) { if (entrou) { status(c, `Campo de batalha encerrado · ${lutas} lutas`); break; } status(c, 'Campo de batalha: esperando abrir'); await dorme(5000); continue; }
        if ((j.jogador.warFieldCount | 0) <= 0) { status(c, 'Campo de batalha: sem entradas hoje'); break; }
        if (Date.now() - ultEntrada < 10000) { await dorme(1000); continue; }
        if (tentativas >= 5) { status(c, 'Campo de batalha: não consegui entrar — tente pelo ícone do jogo'); break; }
        if (cena(j) !== 'castelo') { await irCastelo(j); await dorme(1000); }
        tentativas++; ultEntrada = Date.now(); status(c, `Entrando no campo de batalha (mapa ${id})`);
        j.abrirJanela('warfield', id); await esperaCena(j, ['campanha', 'batalha'], 12000);
      } catch (e) { status(c, 'Campo de batalha: ' + e.message); await dorme(3000); }
    }
    if (!ativo()) { try { const ev = j.cena && j.cena.evento; if (estaNoCampo(j.cena) && ev && ev._destravar) ev._destravar(); } catch (_) {} status(c, 'Parado'); }
  }

  // ---------- Mina de Ametista (Coyote) ----------
  const ehMina = cn => !!(cn && cn.raiz && cn.raiz.name === 'campanha' && [30000, 30001].includes(cn.mapaId | 0));
  const MINA_VAGAO = [3000003, 3000102], MINA_ENTREGA = [3000004, 3000103];
  const minaAberta = j => { try { return !!j.eventos1.mineralAberto; } catch (_) { return false; } };
  const minaPode = c => (c.jogo.jogador.nivel | 0) >= 25 && !feitoHoje(c, 'mina') && (minaAberta(c.jogo) || ehMina(c.jogo.cena));
  const minaTipos = new Map();   // aprende quais pontos do mapa são minério: "tipo|sub|nome" → { ok, falha }
  const minaChave = n => [n.tipo, n.sonType, n.nome].join('|');
  const idNo = n => n.campDataId || n.id;
  function minaPontos(cn, evitar) {
    const eu = cn.proprio, l = [];
    for (const n of cn.nos || []) {
      if (n.state !== 1 || n.resource === 2 || MINA_VAGAO.includes(idNo(n)) || MINA_ENTREGA.includes(idNo(n))) continue;
      if (n.tipo === 171 || +n.sonType === 2336 || [1, 41, 42, 62, 63].includes(n.tipo | 0)) continue;         // portais e monstros
      if ((evitar.get(n.id) || 0) > Date.now()) continue;
      const k = minaTipos.get(minaChave(n)) || { ok: 0, falha: 0 }; if (!k.ok && k.falha >= 3) continue;
      const nome = String(n.nome || ''), vale = /avan[cç]/i.test(nome) ? 100 : /m[eé]di/i.test(nome) ? 60 : 30;
      const parece = k.ok ? 3 : /min[aeé]|ametista/i.test(nome) ? 2 : 1;
      l.push({ n, parece, nota: vale / (Math.hypot(n.x - eu.lx, n.y - eu.ly) + 400) });
    }
    return l.sort((a, b) => b.parece - a.parece || b.nota - a.nota).map(x => x.n);
  }
  async function loopMina(c, ativo) {
    let j = c.jogo, entrou = false, tentativas = 0, ultEntrada = 0, alvo = null, desde = 0, mexeu = 0, coletou = false, ultAndar = 0, falhasNpc = 0, evAnt = null; const evitar = new Map();
    // responde "sim" só à conversa do NPC que o bot foi visitar
    const falarCom = async (cn, ev, ids, mudou) => {
      const no = (cn.nos || []).find(n => ids.includes(idNo(n)) && n.state !== 0 && n.state !== 8 && n.state !== 9); if (!no) return null;
      let respondeu = false;
      ev._dialogo = function (t, i) {
        if (!ativo() || !ids.includes(t.nodeId | 0)) { delete ev._dialogo; return ev._dialogo(t, i); }
        respondeu = true; j.socket.enviar(5033, new (j.Escritor)().int(1, t.mapId).int(2, t.nodeId).bool(7, true).fim()); return true;
      };
      try {
        cn.visitarNo(no); const t0 = Date.now(); let t1 = 0;
        while (ativo() && j.cena === cn && Date.now() - t0 < 45000) {
          if (mudou()) return true;
          if (respondeu && !t1) t1 = Date.now(); if (t1 && Date.now() - t1 > 6000) break;
          if (!respondeu && Date.now() - t0 > 6000 && cn.proprio && cn.proprio.parado && Date.now() - ultAndar > 6000) { ultAndar = Date.now(); cn.visitarNo(no); }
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
          if (!minaAberta(j)) { if (entrou) { status(c, 'Mina de Ametista fechou'); break; } status(c, 'Mina de Ametista: esperando abrir'); await dorme(5000); continue; }
          if (Date.now() - ultEntrada < 10000) { await dorme(1000); continue; }
          if (tentativas >= 5) { status(c, 'Mina de Ametista: não consegui entrar'); break; }
          if (cena(j) !== 'castelo') { await irCastelo(j); await dorme(1000); }
          tentativas++; ultEntrada = Date.now(); status(c, 'Entrando na Mina de Ametista'); j.socket.enviar(8633);
          await esperaCena(j, 'campanha', 9000); continue;
        }
        entrou = true; tentativas = 0; const ev = cn.evento, eu = cn.proprio, carro = ev && ev.meuCarro;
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
        if (carro.minerals >= 200 || carro.pick_count >= 100) {
          if (ev._cancelarColeta) ev._cancelarColeta(); alvo = null; const h = carro.hand_count;
          status(c, 'Mina: levando o vagão para entregar' + resumo);
          const r = await falarCom(cn, ev, MINA_ENTREGA, () => !ev.meuCarro || ev.meuCarro.hand_count > h || ev.meuCarro.is_own !== 1); if (r) falhasNpc = 0; else { falhasNpc++; await dorme(1500); } continue;
        }
        // coleta
        if (alvo) {
          const k = minaTipos.get(minaChave(alvo)) || { ok: 0, falha: 0 }; minaTipos.set(minaChave(alvo), k);
          if (ev._coleta) { if (!coletou) { coletou = true; k.ok++; } mexeu = Date.now(); status(c, 'Mina: coletando' + resumo); await dorme(500); continue; }
          if (!eu.parado && !coletou) mexeu = Date.now();
          const sumiu = !(cn.nos || []).includes(alvo) || alvo.state !== 1;
          if (!sumiu && Date.now() - mexeu < (coletou ? 1500 : 5000) && Date.now() - desde < 60000) { await dorme(300); continue; }
          if (!coletou && !sumiu) { k.falha++; evitar.set(alvo.id, Date.now() + 60000); }
          alvo = null;
        }
        const pts = minaPontos(cn, evitar);
        if (pts.length) { alvo = pts[0]; coletou = false; desde = mexeu = Date.now(); status(c, `Mina: indo até ${alvo.nome || 'o minério'}${resumo}`); cn.visitarNo(alvo); await dorme(500); continue; }
        status(c, 'Mina: procurando minério' + resumo);
        if (Date.now() - ultAndar > 6000) { ultAndar = Date.now(); for (let i = 0; i < 8; i++) if (cn.perseguirAte(Math.random() * cn.mapa.largura, Math.random() * cn.mapa.altura) === 'anda') break; }
        await dorme(1000);
      } catch (e) { status(c, 'Mina: ' + e.message); await dorme(3000); }
    }
    if (!ativo()) status(c, 'Parado');
  }

  // ---------- Fazenda (Coyote) ----------
  async function loopFazenda(c, ativo) {
    if (!ativo()) return;
    if (!c.jogo.fazenda) { status(c, 'Fazenda ainda não liberada nesta conta'); return; }
    if (cena(c.jogo) === 'batalha') { status(c, 'Fazenda: esperando a luta acabar'); await esperaCena(c.jogo, 'castelo', 300000); }
    status(c, 'Cuidando da fazenda'); const fim = await etapaFazenda(c);
    placar(c).v++; status(c, fim || 'Fazenda: pronto');
  }

  // ---------- Boss da guilda (Terra dos Sonhos) e Altar da guilda (Coyote) ----------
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

  // ---------- Piloto automático (Coyote) ----------
  // Cada conta faz sozinha as tarefas marcadas para ela. Ordem: chefão aberto > eremitério e boss da guilda > campo > arena/coliseu no horário > diárias > arredores > campanha.
  const TAREFAS_PILOTO = [['chefao', 'Chefão Global'], ['eremiterio', 'Eremitério da guilda'], ['bossGuilda', 'Boss da guilda (Terra dos Sonhos)'], ['campo', 'Campo de Batalha'], ['pvp', 'Arena e Coliseu'], ['mina', 'Mina de Ametista'], ['diarias', 'Missões diárias'], ['arredores', 'Arredores (astrolábio)'], ['campanha', 'Campanha'], ['fazenda', 'Fazenda'], ['planos', 'Bot de Planos'], ['natal', 'Evento de Natal'], ['altar', 'Altar Divino da guilda']];
  // Planos gasta itens e exclui planos: começa desmarcado em toda conta nova
  function pilotoConhecer(id) {
    cfg.pilotoAltarVistas = cfg.pilotoAltarVistas || [];   // Altar Divino é opcional: começa desmarcado
    if (!cfg.pilotoAltarVistas.includes(id)) { cfg.pilotoAltarVistas.push(id); cfg.excluidas = cfg.excluidas || {}; cfg.excluidas.p_altar = [...new Set([...(cfg.excluidas.p_altar || []), id])]; salvarCfg(); }
    cfg.pilotoCampoVistas = cfg.pilotoCampoVistas || [];   // Campo de Batalha também começa desmarcado: só entra se a pessoa marcar
    if (!cfg.pilotoCampoVistas.includes(id)) { cfg.pilotoCampoVistas.push(id); cfg.excluidas = cfg.excluidas || {}; cfg.excluidas.p_campo = [...new Set([...(cfg.excluidas.p_campo || []), id])]; salvarCfg(); }
    cfg.pilotoVistas = cfg.pilotoVistas || []; if (cfg.pilotoVistas.includes(id)) return;
    cfg.pilotoVistas.push(id); cfg.excluidas = cfg.excluidas || {}; cfg.excluidas.p_planos = [...new Set([...(cfg.excluidas.p_planos || []), id])]; salvarCfg();
  }
  const pilotoFaz = (id, t) => { pilotoConhecer(id); return !excluidas('p_' + t).has(id); };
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
  const SEM_HORARIO = ['diarias', 'arredores', 'campanha', 'fazenda', 'planos'];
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
        await ({ chefao: loopChefao, pvp: loopPvp, diarias: loopDiarias, arredores: loopArredores, campanha: loopCampanha, fazenda: loopFazenda, campo: loopCampo, mina: loopMina, planos: loopBotPlanos, natal: loopNatal, bossGuilda: loopBossGuilda, eremiterio: loopEremiterio, altar: loopAltar })[t](c, segue);
      } catch (e) { status(c, 'Piloto: ' + e.message); await dorme(5000); }
      if (!vivo()) break;
      if (!parou) pilotoMemo.set(c.id + '|' + t, { chave: t === 'pvp' ? chavePvp : dia, ate: Date.now() + (t === 'pvp' ? pvpDescanso(c.id, chavePvp, placar(c).v + placar(c).d > lutas0) : t === 'bossGuilda' || t === 'altar' || t === 'eremiterio' ? 2 * 60e3 : t === 'chefao' ? 60e3 : t === 'campo' ? 3 * 60e3 : t === 'fazenda' ? 60 * 60e3 : 30 * 60e3) });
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
  const LOOPS = () => ({ pvp: loopPvp, chefao: loopChefao, arredores: loopArredores, campanha: loopCampanha, diarias: loopDiarias, planos: loopBotPlanos, natal: loopNatal, multi: loopMultiplayer, fazenda: loopFazenda, campo: loopCampo, mina: loopMina, piloto: loopPiloto });
  // divide a tela se alguma conta que vai lutar quiser (ajuste por conta)
  function dividirNoPvp(lista) { if (!grade.on && blocosDasContas().itens.length > 1 && lista.some(c => cc(c, 'dividirPvp') !== false)) ligarGrade(true); }
  // Coliseu/Arena automático por conta, mesmo com o piloto desligado: começa sozinho uma vez por horário
  const pvpAutoFeito = new Map();
  setInterval(async () => {
    const nome = pvpAgora(); if (!nome || cfg.pilotoLigado) return;
    const chave = chavePeriodo(diaJogo(), nome);
    try {
      const l = (await contas()).filter(c => cc(c, 'pvpAuto') && !porConta.has(c.id) && !estaNoCampo(c.jogo.cena) && !lutaDeCampo(c.jogo) && pvpAutoFeito.get(c.id) !== chave); if (!l.length) return;
      window.__botParar = false; dividirNoPvp(l); for (const c of l) { pvpAutoFeito.set(c.id, chave); rodarConta(c, 'pvp'); }
    } catch (_) {}
  }, 10000);
  function rodarConta(c, modo) {
    // a conta troca de automação: o token novo faz a anterior parar sozinha só nela
    const token = {}; porConta.set(c.id, { modo, token });
    const ativo = () => { const r = porConta.get(c.id); return !!r && r.token === token; };
    c.ativo = ativo;
    estado.placar.delete(c.id); const p = placar(c); p.modo = modo;
    LOOPS()[modo](c, ativo).catch(e => status(c, 'Erro: ' + e.message)).finally(() => { const r = porConta.get(c.id); if (r && r.token === token) { porConta.delete(c.id); atualizarModo(); desenhar(); } });
    atualizarModo(); desenhar();
  }
  async function iniciar(modo) {
    estado.ultimoModo = modo; window.__botParar = false; if (modo === 'diarias') estado.resumo = {};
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
  };
  const svg = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

  // Seções (ordem do trilho) e automações
  const SECOES = [
    ['piloto', 'Piloto automático'], ['contas', 'Contas'], ['ganhos', 'Relatório de ganhos'], ['diarias', 'Diárias'], ['pvp', 'Arena e Coliseu'], ['campo', 'Campo de Batalha'], ['chefao', 'Chefão Global'], ['arredores', 'Arredores'],
    ['campanha', 'Campanha'], ['fazenda', 'Fazenda'], ['mina', 'Mina de Ametista'], ['multi', 'Multiplayer'], ['planos', 'Bot de Planos'], ['natal', 'Equipe de Natal'], ['minas', 'Minas dos planos'], ['visual', 'Visual'], ['config', 'Configurações'],
  ];
  const AUTOMACOES = {
    mina: { titulo: 'Mina de Ametista', desc: 'Pode iniciar antes de abrir: espera, entra, pega o vagão, coleta até encher (200 minérios ou 100 coletas), entrega e repete até o limite do dia. Fica no piso em que entrar e não ataca outros jogadores.', modo: 'mina' },
    campo: { titulo: 'Campo de Batalha', desc: 'Pode iniciar antes do horário: espera abrir, entra, procura um inimigo que não esteja em luta, ataca com runa e habilidades, espera renascer quando morre e volta a caçar até o fim. Só entra enquanto a conta tiver entradas no dia.', modo: 'campo' },
    fazenda: { titulo: 'Fazenda', desc: 'Tira os insetos, capina, cuida dos animais e colhe tudo o que estiver pronto. Se marcado abaixo, faz o mesmo nos amigos, rega e revive as plantas mortas.', modo: 'fazenda' },
    diarias: { titulo: 'Diárias completas', desc: 'Bar, arredores, campanha, recompensas, ciclos, labirinto, abismo, guilda, multiplayer, glória, 1 julgamento nos planos, fazenda e chefão — faz só o que estiver disponível.', modo: 'diarias' },
    pvp: { titulo: 'Arena / Coliseu automático', desc: 'Cria a sala, entra na fila, luta e repete. Na Arena, se as contas já estiverem juntas na mesma sala, lutam em equipe: as outras dão pronto e o dono inicia. O servidor decide Coliseu (09–11 · 21–23) ou Arena (11–13 · 19–21). Sem adversário, descansa 5 min e tenta de novo até o horário acabar.', modo: 'pvp' },
    chefao: { titulo: 'Chefão Global', desc: 'Pode iniciar antes do horário: espera abrir, entra na hora, luta no Auto (o jogo reentra sozinho a cada morte) e volta ao castelo quando o chefão fecha.', modo: 'chefao' },
    arredores: { titulo: 'Exploração dos Arredores', desc: 'Explora com arqueologia ou astrolábio (escolha abaixo) usando a busca automática do jogo, destrava o personagem quando prende e, no fim, caça os monstros do dia (5 normais, 3 elite, 1 chefão — completa até a meta). Volta ao castelo no fim.', modo: 'arredores' },
    campanha: { titulo: 'Campanha 10× (energia)', desc: 'Varre a campanha escolhida com toda a energia (20 por rodada) e acelera — de graça com contrato dos elfos, senão com vinculados.', modo: 'campanha' },
    natal: { titulo: 'Equipe de Natal (Caça aos Presentes)', desc: 'Funciona com 1 a 4 contas suas no launcher na mesma equipe (o resto pode ser gente de fora). O líder inicia quando o horário abre; em cada rodada, cada conta descobre a própria cor pelas outras contas do launcher ou por eliminação (1 de cada cor) e vai coletar o presente dela. Para depois de garantir o prêmio do dia.', modo: 'natal' },
    multi: { titulo: 'Multiplayer (Portal dos Heróis)', desc: 'Faz o mapa multiplayer escolhido abaixo do começo ao fim (monstros, portais, chefão final e baú) e repete até acabarem as entradas do dia ou chegar no número de vezes escolhido. Mapas novos que o jogo adicionar aparecem na lista sozinhos.', modo: 'multi' },
    planos: { titulo: 'Bot de Planos', desc: 'Abre o plano do tipo escolhido abaixo, garante a mina do 1º piso (Elite, se marcado — senão exclui e abre outro), pega as chaves de ouro no transmissor secundário, sobe pelos pisos e ocupa a mina de cada olho. Coleta tesouros. Para quando a essência zera.', modo: 'planos' },
  };

  const css = `
  #lrp{--bg:rgba(10,10,8,.94);--bg2:rgba(255,255,255,.04);--ln:rgba(255,255,255,.08);--tx:#ece7dc;--mut:#9a958a;
    --ouro1:#ffd21f;--ouro2:#f2a900;--red:#e11d2a;--ok:#4ade80;--azul:#7cc8ff;
    position:fixed;top:44px;left:0;width:0;bottom:0;z-index:2147483647;--gl:52px;font:13px/1.4 Inter,"Segoe UI",system-ui,sans-serif;color:var(--tx);pointer-events:none}
  #lrp *{box-sizing:border-box}
  html.moldura{--bar:#090907;--hairline:#4a3b08;--bg:#0c0c0a;--card:#161510;--card-border:#3a3115;--field:#100f0b;--field-border:#40371b;--surface:#211e13;--surface-border:#4a3f1c;--hover:#1f1b0f;--pressed:#332b12;--accent:#ffc800;--accent-hover:#ffd94a;--accent-text:#141005}
  html.moldura [style*="color:#ff0000"]{color:#ffc800 !important}
  html.moldura [style*="background:#ff0000"]{background:#ffc800 !important}
  html.moldura [style*="background:#ff0000"] *{color:#141005 !important}
  html.moldura .lr-prim,html.moldura .lr-prim *,html.moldura .lr-bt.p,html.moldura .lr-bt.p *,html.moldura #lr-dialogo .db.a,html.moldura #lr-dialogo .db.a *{color:#141005 !important}
  html.moldura #lr-barra .ib .gema{fill:#ffc800}
  html.moldura .lr-cartao:hover .aro,html.moldura .lr-campo.foco{box-shadow:inset 0 0 0 1px rgba(255,200,0,.7)}
  html.moldura .lr-mais:hover .tracejado rect{stroke:rgba(255,200,0,.7)}
  html.moldura img.lr-x[srcset*="logo.png"]{content:url(data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAACgCAYAAACLz2ctAAAACXBIWXMAAAABAAAAAQBPJcTWAAAQAElEQVR4nOydB7hdZZX+f7ueXm5N7xUSupQEEBAEUZDmKNhGZxzHMmN3bOPM6J9xnBnLKIo6NlQUFEVRbAgohBpIAiQhCent3uSW3Hbqrv9nfXuf5CS5gUAuCDjf89zk5ubcU7797lXe9a71aeED/N8CHdDiL1kBqK9n6zXCA77+Ypf5F/jJtSYwyMX3nwRseaAAFIG2+PsckAISgBE/Tn7fAWpACRgG9gADwFD896FeQ4+/wvgxf1GA/EsBYPNF9uOv5jUFmA0cBcyNv5eftQOtQPIZvrAHDAJ9QDewEVgPrAGeALbGoA3+UgH5YgZg40I2LFzjIqeBBcCpwGnACcA0IHMYz9rsOkdbDRfecLVmDGL5mg+c0/RLAbAdWAU8BNwPrAB6DwCk+WK2ji82AGqxWzwQdGLRXga8PAaeWLcDV+Mic0A82Pj7wJ8/nXUgcBs3x7T461Xxz8VaLgPuiL+Wx1a0+Xo9G/Hpn229WADYiMX8pgt2NHAx8GrglNiSNC9/lOSg8TxjvQ4F3LDpS49jzXPjL2JX/XvgF8C9TZ+t2bq/oK2i+SKxdg0wdQKXAVcBZ8YXqbH8JiA8m2A7UmAGMaiMOCaVr/cB64CbgR/FbjtouoYvWCC+EAHYAI/XZBEWA28DLgVaRgGd/kwAF4b7/g7Cw/e98muaBnr8C/L901j6AU8VxO99HvAx4COxe/4O8HOg/kJ2zy80AJpNwJMLdQXwLuDspsc0LMNhg04Apq50U2Ql4NGt6HvNAv3p7lQY57cahB74/j7epwFO7amB2Wypm8H48vhrA/BN4Dqg54VoEV8oAGy4Wi9+z28C3g8c0/QYP35cswUZdTUsmvwtIDAs0EzQ7fjhiqzRGOoNMUyd9dtCtu4Cy9QJG2bxEEuez/c1Mik4+SgfP9BoKYaYuaZIz42+AvkKDhuQzWBsTq7+E/inGIjXAF0vJCA+3wHYSBAaMd6bYjd01NO1doIbP77YhgmG0Mhi4Xwo98HOXnhkvcmu/pD7Vhp4gc5Dj8vLmuwZDimVG770MEKtUFOvMbEjwHU1FswM6CgGzJwEC2aEzJwUMmcKtLUH6MIwysvU9wFSWd8nv430A6yikOQfBf4e+DrweaD/AK/xvFzmCyDOk3UB8Ok4myXe9EZsd3igS4AZX+zKHo3VqzXuX6Vz72May9dp7N6jMVJqcNWCgJB00lQWzzSgpSDPd5hxvhaq1+4b1NSb/OMyncDf50mTSWjJayyY4bP4mIAzjg04fm5Ax7jYCrsQVqP3/hRgbLaKfhz/yg36t8B/AF+J99A4gGZ63izzee5u58QuRjLbwwaeWBFxsaaATopmvsau7SG3LbX45T0aj23Q2LpLw5HwXYNEQtyrgCxUV8nUQ2pOSN01sMwATQvxDqydHMaS55SVExevReBV5jyAoZGQOx7Wuf1BA82A8W0BR02H80+u86ozLBbOcTGFMnfAr0Q3k2E8aSLUDERhA74YA1EAeevz1Rqaz1Orp8cb94m47tpM4D6ptZOLpKdBT0DPFp3fPaDxyyU6Sx416OmXoE8nkQhJ2pBJ7stw5W8BmVi7/mFoyWp8+x+TrNwScPWNZYoFXSUSzzSLPnCZJhRiYMr/D5U0/rgM7lya5NPf1ThpXsgrTzd49el1jl6ggx5ABTw3soiNDPspgLgQ+BXwE+BDceWlsYfPC2toPg+t3iLgq3GJrLFRTwk80yIK9GsaS1eYfP/XLrfck2DHrsglSlLQUtCUG20GXGM1LujAEJx9nM333mcwdfIIV5RtHtqY4vfLaxQzmnqtsVjqfYf7nkmAX8hE4YLnh9y70mLJipB//47FuaeYvPECh0vO9LGKGtRD/HrsCg7tCxpuV9ZrgfPjOPEbzydr+HwAoBXnhcRx3j83JR6HzGr3Ak+5WZ1qX8Bv7tD4/I1Jlq8LqdcM0qkwjt0iK3coN2roUHehWodPXJng6rdq/Opul3/4qs0PP+jzrXcZLP6oSe+wT8KMnmusV3gAIHPpUN0Unm9yy10ht9xtM3uSw99crPHXr9KYOEUyFvDKTxonNsvLinGCIpWhtwM7nw+Zsvk8cLluHOtdFxPKNFUCRl3KVYrFK2gMdOl87dsa3/6lzqYuC90IyaYgnYgA+lSxm1ieoTK05XR+/rEk5x7r8fefd/j2HZaiUz7yPY1rP+LwqatS/O01FRLWc1NzCCSOjbeiKKKwMGRbj83Hrw34r+sNLnmpxj+9weXoY0K1g25FYtdDUjnNbveVwKNxxvyzAzzQXwwA9XgzxAVcCfxvrLNrWL1Rt7GRFZotMLLb5Jrvwjd+rrFtl04yqVPMRUmEXLzDSRoEfOJyT5yjc+snLQaHXY79h4A1O2wK2RCNkG/+IeTVpxq89UKHm+5N8LvlVQoZfcxc8eGsRuyZtEMySQ3XC/jerQY/ucPgdef6fOSNDvOPi5SInhN9rqfYd6Ftfgr8T8yn+n8ul/znAGDzB/0c8MH4+wbLf2h3m42ywpt/ZfDJ/7V4fGNAKqWr7NUP5Ovw3kEjdhoYCrjyrCTXf8DgB39weMc3NLzQoiUXKACLa/Yx+MxNPq842ecTr7W4a3UEvsNkBMd0hXEYITdh9JnhultNbv5TyEffHPDOy6E4wScciW5Cef9PYQ2lxnxSbAS6DgiHXpQAbIAvG9cxz2tKMvQndbdZnUcegQ9+Ce58OEEiEdBa1FTA/nQoEnFR8jU4DB+8IsV/vlnnPV+rc+3vDNJpSOouricPAi8IyaU07lkDP7nb5LUX1Lnk1DQ33FWimDUU6P8cK4z3RVZLIcD1DT5+rc7Xbob/fLfBVa90FBvgllDZ9iES5oaa5sxY9nVZrEl8Ti3hcwnAxt01Pwbf/CaXe2irl9dwh0I+8j8W19wklIVYvEDd4e7T3CaxHAEaw8MBX/r7NG89N+Tcj1W56/GEcrlhEOD78X2gsKVJAq2+/c4fQl57dsi7L/S55UETv7lw/GdcnlhEYaALGn1D8PpP6nznVzpf+bDBvAUu4VCU3BzCGsreywcZB/wpTk6+1/Tz8MUCwAb4FsWkaOuTga/B55kF+NNdFv/4uZBVG6GQ02Oa4um/AQGfH2qUqgHf+UCKcxcGnPw+h3VdCVryAZ4Cszz//nsuRi6b0rh/bciyNRqnLwx46QKT3y+vUxhDWmYsLKIQ38lCyO0P25z8Vo2r3+7ynjcaGJqPW47+f5TVKP/YcSIoYPyvJsI/eKED0IzBd1FMiKaeLN4Tq2ZlIawZfOhq+NJPJF4zaS2GkcULnzn4KtWAmz9qc9Qkn1PeF9BTTqh4T+q1+7LHAx1WiKlrDJZCfrPc4qQTy7xmcZHfLW+ooJ4/K4xjxGIOPC/kvV9IcMsSjW9+zGfmURpuf1RWHCVTbqZrpPLUAXy4ST4RvFAB2Ign3gD8oKkTTT/U5lltsH61yd/+e8iSFRYFoSCIwfcMlmx2EGqUKz4/+1iCGR2w6IM+Zc+imPZUvPdUsqgQH003uGulxz8PWZx/fJXpnQa7BkNsM6pkPJ+WL25ZR8XIdz4UsvjtSb76wTpXXKrBUJS8PEmC4sdVk5ZYYxk8myA0nwPwvQX4bvyzuNK//1JiT03Ap3Hjz0ze+4WQngGbtmKIcwThcANYI6WA6z+cZmq7zxkfDXADi0zCj0AtpbCneB4J94QCeXw7bOg2mTPN4cTZeX5+7wBJy8J/viGQ6IaWzyex4XAJXvOJJB9Y6fL59/sYdohXPSRd0+AEpY6ciBVIzxoIzWc55ntDDL4G8A4Cn7oblfBT5z3/ZvCVm0QcYNGSPzLwqWfUNAaHA655V5q5EwLO+ZiPF9qkbR/Pj+LJw1shlqHTOwSPb/eYMxfOmO9y8z3PB1X/ky/xKrYFCTvkCz8yeWiNzvX/5jJ1BrjD4aHiwkZN/o0xGN/SdA3D5zsAraaY7weHsnp7KRbVcWtw1cd0brxNpyj12uCZqU+al2loDAx5/MsbMpx9dMiZH3apBw3widt9evuoiyIm0Fi3w4SwwokzPZJJi0BEfM+oUe65W4otCsUlw5IVOue82+LOr3hMmwPeYBQXjraFMfj+Om60f88BOsTnJQDNpmz3J092x6hkIw9bN+m85uM6D69tSjSO9E2oCkfAW85P8tozNM77aI2yl1BuN6qmHN7+Hfwonw27ElDXmdaZYnyxyq5BsAWTzz8vfNCSvRUQ7ujVOektBl//CLzmUhe3/5AZcsMd/2Pcr/z/xponHEsANt6Y8Hu/bpJRaYcC3/YtBue8W2dzl6GY/bEAnwTfQ+WQV7zE4uN/ZXPJpyrsGrEpZjwVnKv6X3g4FivEECHr3n9FgWr3gKOepK3gMLEFdvRpSqDwAsCfWrLHUiev1E1e+wmfG3yT113hqwz5KUD46XjCw9fGEoRjBUC9qcLxyziDGlVG1Qy+s96ps223QWvh6ZPKoy2Blbjutiy86ZwM7/zyCGt2mBRznqIl3AByOrQYYVMHulR8G99HKyBU8WE50BlqNBOFIbqusb0noKfboLNQZXJrivsCP3LnLxQEEsXdCUtcr8Hr/zV661c+NQhly66NR4vcPlZlu7EAoFyfxvW8JVa2HDb48pmxAV/jrYS+jxOGvP3Lw5TdgEzKo+aG1OoeeQ1e1W4wwRRiJRZ1jpIaSVarmTp3DujsKjtoWiStFzqnt1uj/9EkrRMN+vt9pb55IbjfA1cjFEmndN7wr9H/PgUIG7v0k3i6xPqxUNGMBQAbGdMX4/EXo1Y4FMeXh21bDM5uAt+RJhs0iEXh+zwP1w8JAlNZsExCSmshNT8gEYZc1moxzfKo7hUTiOJFlhZbwpAwTo0FhMOqPBI9Utelr0NjUkFnZt6jv5Kma6iOpR8yx3rer0BKdBqkU8Z+IPT2jJqYNAxNS6ykeUlsAY+InjlSADbM8FWxsmJU8KmablISjijmezbAZ/gu9XqIZidEdY8WSG0XHM/HCODiNovpSV+BT7VAyq5pkftVMFQY2jcORgt0PKWDClU92JAsWAa5tOkkMiGDJZ1hNyJ0X4AG8AAQhntBKDvwulf7h6JoGkT1sXHZ7g1HevcdCQAbYtLZscx7VBGp+oCK57P4q48HKuEYq5hPXJ80EKVCn5G6j2FYkSULIsvmBSJaCLkwb3JiWmM4rhA0fOa++G9fDKf+CgOqmka5cYMoNx3t8+w2AxIeQ3scKnVfcY0vaAQSXyPVBajzxk9pLJwZsOC4EG9wVLK64XZfH8+rufZI4sFnCsDmXt0fxmLSRsfa3iXXOeq10LnqYyEPrbXGDnxKSh/SYvv0jQSEAj7TkG5KNHQCfOquz6kpg8X5kFrgxfRLSNgQvEisp+lRhtv0weSPWqApaxn9U9vrY45ujbrI99Sg5kb0xQsxBhyt2iNgE/700o8Y3H6NxrSpPn5t1LJdo99E9Jx3AaufaTxoHmHc95m4V/fQcV+byXv/LeTG2wxaimOXcIjt6kyJ9ALsoAAAEABJREFUKwwUrWIZBgG6iuGMMGTEcZlmapzbpuOHnvq5ClYUQKN4r2HVmsnKhkoiDDQChayoVqzKcYRMbgvU/d5bsXBcR1UZXgwAbIRKyQRs2Glw4Qc0Vl4fYEitW5iAgx1tGFNt349FrY05POGzDcAG+BbFg3JGVbaojLcNbvyZxjU3GarCEUmejnxJgjApA7VaSNW31PiMRvIglEjV9cj4AReNN8hovjSRYRB1w4nWVIntQ0k4Gvu4b0fVz0IdN9TwmkJryYBbEjoTW6IbffeIPJ88U0PN9OJYvg+teVizWedtn9H47mcNgmFPJSuHiAdPBK6Om8mahwk8KwBsdr3SxzHq7sudZGU1NqzWee8XpLarq7jsSFcU14WMS0XZ7UANdEMjiN2oenO+dLiFvLLFYIodUo+l9coxKysoJTV5bGzhYoqlGYqN+DFyzZEFFIvYljHpECIRnd0lATEvyuV6IunSuO5Wg9OP03jbG8AbOGQ8GMSG6OZYWf20XPHTBWAD4f8SNz0f5HobHfyi5/ubf4eeAV0JC440441AAW2JkKwOXcMBmqEr96urLDaaPFFxPE7IBJyc13DcAF3p3yIoyZcVmTj1IYTfE0voN1Ex6jsNqmIB9762IFCjIxOSz3hghAxWn6E48QWygjAkkzF5///4nLZAZ+HRIX4lPJSMy4yTkdOeLiVjPoNqx5y4wTk8JOVSgA9eLYVvk7aiUCFHtusCCzcI6UyHtCcCnugPSOg6mmS10osYJzsV16dV87iwxUZzXUJNKJSIYomI5CjbVROP5NtGdhvL78NGK4AOpTBQ8v3mOX9SejOTUUA0WJeRHbxoVxhKghVSqghRrbHsewam4Spq64DP3XDFQk6/Ox4qcNiluqcDwMbLfr5J1awdpG7Jw113GXz5J6bqZz1S8MmSnoaMCXNadZZtd7F0HV038ENTwUbTJBGB0Am4oM2kFY9KY9yZQpqhwBgRzU0Zbzx0MvqfGHxSAw4NnCDaV5WwqLs+YKrEf7pH3UszPOyp0tyL1waiwpl8RuOx9Qb//PWAz37UwB/wR3PFjVDsU3GlpPdwCerDBWDDr78inrt8UKlNcXIWOEMa7/6cofi2sbg4UQYaMqWgs6XXJwx0ZncmWNUTYCgWWNTKGpW6w6mpkBPSQqEEETjinEwlHOrJojcqsaApMv24+VthUgCqhmJpisqJQoYYmpq0S4RMapH2PJdy1WCgXN+PU3yxLtcLyecMvniDz0Vn6JyxKMAfDlWY1XyZmvqNPxUPDR1TADYiuP845APivt2P/Y/J6o26olzGIuuVuK8omsEgYNOAxyXzi6zZU8MN9LgMBjXfo8P3uLDTxMBXZTOxTeJCBVR7eT7lfiXu0xW9UBd1gvzbkNREOdwoKVGNT/FHjnnFhA5TZXstGBrW2FOR5EZ+78W/NE12x+I9n3e4/1smCfuQrjiMZfzXxnOsnxKEhwPAhj8XYeLxo1m/BvgeecTkmpuke00ol7G5NFoYMj6rsanbYUGbpWiQX250Sds2mnB1uoZT9Xh5i0mbFVIKwdaljNYAlDxJEFEmoR7NUTE1yo5P2+SpDPX1U6+WlRVVPcMqm95HPEdPoVE0fca1eEqkXjJ1yk5kSf8SVhBErnjFOpPP3xDy8fdoeH2jlupUnhdLty4/nDKdeTjJZ+yCP9H0s/1eUQXpdYsPfEkutDEm8qS9Wa9Sy2gMuXDVoiK3PlbF0NLK0ml6yLADMy2dkwo65UBOy4pUHuIeA7lN4yTEUNZQXIehANsyaz7HnHYGt1z3LbLJqHwnRHYEQR03pmDExumaTcaqU8z6KvodsgXAoQLyi90FN5YMAMhmDT73w4ArztaYNzskEBpMH9UKXhonJQ8+FS1jHibt8pZDyazEU5ktGjf/KuCPD5uqCWbsRAYBnTmNVVvqvGJ+ChIhS7f75LM2QeDjE2B4VV7WYWKEXkTJyPg14flUDrH/jaAsXOBRCXWu/MCHuO3b3yLhgpnR1fOJtZWbx9CEiG5sgIzbNUmlXZIpHRIBJV/DdcIXVRXksLJiI1SzdD77fZ3v/jcE1eiWPWA1uh4/EU/ietJlHob10+M2vcbPDko8ZFDQv/5vQCKh7Tdp/shoF5iYBa8uzd8BrzmtyDfuHEBXVz1KPKTJ/ISkxsJMJLkSsAi3FwiJLLemUrtElkxoZVs36e31uODj76XYlubxpUvJZQ08TyIcDVuSXFG9qD5iefdRrTiRSNEqADQ8JHupeEJmB9h/jgExf8YlhiWf07jhDwZvvjPgnDPBLx1UK25YwYtiydbDT2YFzcOwfq+JZfajx34FjWu+K5MLpKdDJjcdeewnL2TrARMKOss3OFxyQoZy6PPQNp+2oqWOPZBqhuW5nNWuo0viIZaqUY7TpYwWqZobGBH170C/x6zzz+Xlb30zS77zXYJaQJg0CL0Q0zIx1bRSoV72zeozTQPLsCikdFJmoFrM6mYan759NeW/oKVr4Lga//pNnXNOk5h61EyzUZ59fyzZOuR6MgA2ECvdUActZf0SqPl8MiItnYoGBR3pasxQHpeFak0Sh4A3vTzHtb8eBjtyvbpmMFJzODkdMiOpEbhi3STGixAXZbQN8EUluFrVx5g0gb96/7ugXKF7/RYl4UmruqGhph9IHKgKbZq2t9c3qfSFGklL3I0L9mRq9nhCOejyLyMH2W/JdsnkhSWP6vzqTz4XX6DhDx1EyzT+JYnITGDToTLiQwGwYTJPj7/CUa1fCr72bZ1tu7Q49jtyAEYvFFJMwfodLhefmEQLAjWhqiUrNeWAauiT9l3OzpponqcqFxK7RV+xxRMQyci2CIL0O/Dm976HlpYCtZ4etm/Zqg74Pe6ouQzu3s3g0JBKUFTlRHjA+KPYdkIBMqODKT4oMRs/lNE2D+4t3f2lrVDoLEPn8z8MuPilGnpMhx2wBD/JmJb5+NMFYGNn5Zc5UPHSiP3KfTbf/qVLIpnCDxpqnCNbollIC53ihLh+wNsuTPL9P5ZxsNU5q76uU6nWOCupMyMRUFU56wFvXh0GE6gs2rANenp9TnvtX3HiSxdTGxzEGxlm5+ZtpCa0MuOUk7n9+zdgK3o/VKoZAVwjubVsSymqC4aOrrZ0Ol7wfJhs/OdbYnxE0X7XCpnyD+edFeCPaEqf2bQal+VNsVqmMppcy3yS5GNcbEJlGQdZv5zGb+8I1FjcYi5QJwKNyZKymxWypc/nsmMsWtImv5GppFmZEuHj+yK1cnmpkM66o2I/ZfVivk+SBt8NsTIttLW2sXblBtJTJ3Px372FerVGKp+nZ+smqn0DXPyu1+N7HuWST7IlQaBEq1oE4Dh5MTUdQzPJiORLAGh34Glyas3/LalR3nCbz3lnjZpjNKojk+Pq2Y9Hk2uNBsDGgwR8+dGSD+XvaxpfvFHHMMa2HmrKcQQS6boB7zovx8/uqdFXT9CZCghDTUnvz8xqzMyKItnAistskXhK3IFOtRqw8KKXs2nlWkUbXPbvbyGdtwgqGnrCZteObiZMm8QZ55/Nr799vWosj+gXUXvIBNSQeiClPmH9EwRqgFEQa3+KmPafZZzy82oJ/ZbLwo9v1/nwGwLmz9UjWmZ0tcxbYgAelgtu7O6o2Ys6SiotRyHA8nWQSQmHNjYQFLcnQ8AHhgMuW2Axd6rJ279XI5NKEfoeLjop1+PscQamDM9VajQR30c1XBENeDWftqnTmHnC0fzm+p9w7Lknc/JZZ+KWHexUkdCpsnvTRo4/51QMy6A0sCdi9CX7FdowCCnJkRx+iGFpmIZJ3Rc33wBghkxavMn/LTX+pAQ33WnyyYV1gspBvbiNf55zqGTkQAA2/vPoWNvV/CQRACUATYRc92uLWk0nlThyrV9jqTKYgMgJ+IdXZ/jjOocNgzKiTWIyjVLN4cQkzEiHVPxIqaJO1ZJfkqMYhBss+bzk9WdQGxqiVoLz33qlsmrYCUJLo75nCCsVMmf+HEYGBiiPVHFdyBdT+L5PtVbFESmWxLmarpIZRx2DEB2bQJghnalEZNeLhIHR5M9G1bK5O/CgUYn7zliRJXyrnbC44fcVPvLmJLZZU9fpAJ8o6JD46ZK4dfewACgMdsOxG82ydDMRsnuLxa33yIBwmZN8kCrrGS/JAypVWDRL47h5ST71mRHsZEqV3XyJzTyPRa0a0v0htLMVl9c8wV/dVzRMmLOYf+qJ/Oknv2bmcbOYs3Au9UoFK5PH0A2G9/Qxdc5McoUCrutRr9VVxjv92GN44rFVaoN9ESMgEjAb05RMe5+GkEBmSRcUGF+oANSaTudUY9z8qF1CuFO5nNLcvw9D8TcxOpO2vrcCJHhIJwLWbktw65I6l1+kEwxJ6LLfCzbAcUUMwP3M1aGOsW+UUPZDlrhaPWVw2wMu23el1DwXmTQ1VkspXqshb3tZkie2hTyw0SBTkAuvUXM1JpkB83M6rsitNCPKxhVpA22zJrJ77XamnrCQ1gnjeGLDJha/+lVRKU230HRTufFqpUwqLUcSydGrUK/WSbdkGTd7JsvuXUpGlDFBdA9blqliSkXmiIuX2TJ1l2JhilCShFJrfoEsXQAn9XHplZZJEa6Ue1QDNfk0jGvRac3rtOWhs8UmkzSxTdm7aAyxnJ03VPFYsaHKjl5fDT+PeraEP/W58Xaby1/ljGaLGh70lLicu77ZCjYDsPHD2XEJpfmX99458m5+sSSphJlhqIKnMbkE8kLS5ji1zeeCEy0+/eMKFc0gHete647DcRmdrAFlRdJJ7KfhOR6JjvHMOuUMNj1yA2efdw6loRHsVJrjzzgTp+qj5VKRwsWtge+gW3YkyXcdBktlOqZNVnZe+nwLGekniNQwqYStDhKUGrEvAlVP6p9lCvkiiaStJP+iSTzsUzSf46XFYBCrXpKSpiNdbgZTOnVOnKFxymyf42almT1RY1y2SsqObqggrClWQ2WfGiQtTe0DKZ/rfmnz1i+HEfMhVjAISaUt7n3UoWenRmc7hG7Exx5g2Kz4kO2nBODL4gfvl/2qXo+ERvd2nXsfdUknE5HaZIyWxFjlkserz7KRIuuvHwnIZ4QEluuukQzqHJ+RslnU/yxJqVAvQ1VYePQCjHQLTr7A7BNPZOOqVUyZO4N0aw637isuT/V+eK6qFUfjDCSmM+ivhxwzazqGH4rOgLxoTv3IAiZtW8WPgS+yh2hivlcdITW5QCplUavLcQhPeT72c7r0OJaTmdiSPKkh60bAcbNMLjwlw8sWukwfp+H6Or17fJ7YWePbj5ps77PYPRgwVLGounIootS7I6OTsDRa0g43fEhnXIv0QewrQEaJY0hXL9z+kM3rL6/h1yV52++mbMDxwlgruPc/mwHY+KGg9KAld4SZlCNPTXb3BxTloJQxSz6ikWkpAq5cnOB3D/hsGzRpbY3q2nUvYIoZquRDhQEqfgkR6jEwYM6ikxnqHWTycUeRyGYZ2AGBhkoAABAASURBVN3LnAVHRVWVZCJi7iURkWxWM9Bi0lwsqJtKM+PoWbi7dpKWoQfy85jTzCRSpCwpxdWiIY/KBZfIZ03yGZv+PfW9cdSfc2mxpZK3Ib1Sjg9pM2BWLmRGAXQXFi8MOWGmxy/uC1m2QWddV0jfSBLHlzk6EYks7TViCJQ2cm9CIiA2WLs9pHtQpicI1SUHGjd/YkGqza1LKrz+EhtNi2RxTatxly6KZ8sMNEhp84B2y3T8oGbUqqWmCvg2v7lHjmlMq/EVY7VUQ1E14KQpGkdNNLj6xxWMRFpFd0KA1GtVjs7oJAxpFpIkJC65BQHZzgJT5s6iNLSM+ScuVCGCxG4TZk9TMZqZSEauIrZgumkQ1CMjWPN8WtpaGD++g7Ub1imrqvkaTjw/sGilKNhpSrkQx5fReHIc1pCqArS1Zli/eTA+3eDPg0A9TiQkiSjVozaEuUU4d5rGOZN16o7Gbds1lvRp/OkXJvWbbaHWsSxJJkI1pF3TJHmLgNY0oWS/bxQx74VU6i75XFZlu1HTfgy/QLQAPn9akaSv26G9TdzwQYppFarHfcR3NJqZzAM6m6TVctKBAFQWxITSnpBHNlgkE77KgMZqyRuVIUKXL0qyc1jnni0a2WQUMYdagOk5zE0ZOL4XNZWraVUa9WpI27yp2NkUqXyWtmIrlUqZbDZDtq0jolJsK2o+0nQCucWjJhFCzVAhxMIF08gkU9RLdQbqMHVcJ8FICLurJDNJMgmb1pxOuaSpBiuv0kdK28WECSL7euoJ+89mFltzoVYP6chpnDfD5qq5HufPFG2Fyc8f17hmecBjPR6pZE4xFhkl1JWESrZA7mCdQHVcxVS+0E9SU9/vTcugpqj6JUqnhGXsHcjU+M2og06jZwBWbgg4Z4JOIPHm/k/UKOe+NAag+t9mC0gT97cf/aL6txMaa1e7bO7OkEpEH2IsltL+ic7MDHjVqQluW+Ex7Bhq7Ib42LrvUdBDOkRtE4gd02MXoRO6AW0TJxE4HqlcjnS+gDtSIVkoYBkJ5WKFmtcFKCLRiiuRSjQTatiJBMcee5QCqO94DNdh4lGzGXxQ4mTIptNohkbaTlKqijZRfJyU4dYybqLcDM99/Gfo0dSJ4WrAnAkmrz/R5or5AccUq8oa373J4tP3ety/TU65s0glJEutgpZSCh/F02nmATZbNkaU7IaiuBq1JTWoM2qKURyUMhSulEMjOX7zcygFkVdnyWM255wzKj4aGGuciLpfEhIeAEAOIp9Ng/tWiRK4SiaVxB+jI4LEvFcqAWdNN5jZafLRFSUSlrh4AQ+UHYfppijhfZW5qjfsh5gtrYyb2E62rUUBLVNsIZFK4Y1UybQU1d2sG/LoyGIq4Eri4gUKfFLxSCZTZLNZnHqdaqlKvmgy65j5jCx5HFtPkBDqJhSBasDuqketDllX5nWvZf6MxvF2z4371eLelKFyoJRHH7gky7tO0xhvDIBvsLMrw3/drfOjx2UQk5yBItxeQF2stlR5fAfbtKNrKRtx6FeKVT66CnVE2tawiSnbYKTiKE8gFavmAphiAvQE960UbstRHuqAvWncrcfEJV7ZSC26Qvv4v+MOeHD84dX0R+55LInKx8cw/lMKZk+oF4M9wzUe36mpo1cjakNXvb7TM5pqQsfS1Uw/twpt06aRGjedVK6gpDm6lVQnKkmHm5XKRsOIZCyCsngCuEC1WwqvJRmgYZnYiRSB7+F7Mmx8hFnHzadt0iRCw8S2TBXnCGDDwGVH2aG/qtGm7VCff9rUQGSEz0kCYuiRCLTmBVx4qsmnL7E5qViCioOr5bj+0RxfusNj+7CmjnNNB77KYCWXkhq27EPdq2Fo0i4rk/2jEOZJDqJvXB3Fo0qmZ+keqQT0jsTh1wF9P7JXqYTOmo1VentTdLRWCdUJVAdt0LiY6lveDEB51BRg+t5XbqZfrJCRPptH19WVPF1Uw2NS/RDrIgEsIS871ua+tT69FZtsHgJfxwwdcqHP1KSOE3pKXCYmc8SF3IxZ2Mm8EgzIrajAho5u2+ipDIEmnfyRnxAeT72cPNS0Cf0AM9+iwCymxalV2F0LOPfMBWrEW2CYpGwLyzQJfBczDNhT8dkxnGC+tgcqQ0yakSKTiTSQqgd6DICoqVOdmsIEFetpDJdDOjp9PnOZzTuODkhUB6Bqsnq4nc/8xuDODSbZdIbObJ2660Tt9Fp0xJj6jMKByrgRp0wmKcYnTpkP4xI2YjwhpYsZnQ3dniKwhUPY/1Jq2FbAjr4Ej6zzePnZID1io8SBejzgUgAoqcXetzE7zoL3e2uqSdEM2dFr0rPHGbN5eHIDiknvG/FYMAnmT7f50W01JXtK4FHTNTKhS0IPaDGs2I1KQBwdNdUxcTK+WGJpTvI99Y4VZW0msIQ6Uf29EmTHDkQeaxgYCZFdBSSKbQTVEpZlMdQ3jJ5NMWPGZIarFSpunWwiTdK0cEM5WUmkCAFP9OicV/MJ9lSYOD5PS8Gmu6eObR95LKhLbOdKkK+pudPSCSgjgUX98/LFGp99rckJyQoMBYSpAt9bluVzt4eUawkm5i2cwFOuUT6zmhYWRO08IrINXF+Nr6v7DnW3QtLOqASsMbvxsCZTJAJyadjaFx+iOQp4hSkJfJP12yq8XN2UBwElbHLDajUD8KjRxKdK/WLDyvU1BktZWgruEZXfokA2YHJ7gvmT89z6QBeL5lkqplixOVRHCOiaTzKEvODL1EmpCyLfi+IlUNxfob2dUPOpDI0oGWnE22uYtqm62CRQlk3eW1sXSx6aymK6to2dzSjLl0xl6KpsZ/aMceQTtopxBsoOmVSOlJ1Qd5sduqq+uazLwSvbhBs9snMcWuSYhu5YjxgeGfjqdemnhpMXJrn34Qrlqk6h6PHRv7b4wGkBqXJFxcXdxjj+65cpfr3SIp006SxITCZBv8x1ltJaVJ8Xdyv7Iz+TipUrltyyqbkORpDAFBZAHqcy2kNfT7GkUiNuybiqG3Fjt2jXqmrcyYHxb5SUuTy4OuRdoVSfqgc9Xfy3iF1k7SftnTf6W4gM4q5+9fgjdr1ysWqOxoIZOifNCLj1AZ0zj8mwbids2qORyWk4vk7C8ciaOkZCzH+gxqypGQeqHp0kUcxhmjIjxsSyU/iuVCskXpKNicoBAkBRtAiVo+T6uoaVSKEZZlQblhjHsrBsg+MXzlN5j2TkFcelrZjCsgzc0FLDZ3UzZNMI9JUNcpt10jMdxo/XeGTlkQnzdQGfo5FKOnzk/Z3ccP2AGrp5+inw2TdbnN7hQr8L6SS3rSnyxd+m6B7OML5FdIsefmBjGAGaLgrwCIhircV1S5OWfCY5ZkxsSj1wFVj1sEQxXYjq2/I7yluMflySeBIRKkxoVa0zbOqTOPIQrVjibQzoGzKQ7GcUbWBjq2Y0xC4CwEZGMeuAB+37R5jkgVWCZmnXPrL6rwpJgoCT5uosnCLP6bNgLjy60mfItcir+X1Q0Hwmpyx8GQSuRV1tks+aXki2kFdAMhIGCel+U+N5LSWnkpFtsmkSZHuug5mSxqYoYJa2IiOVQZEQQs3Ij32fRDJJa3s7ge5RCWTYeZ18Oq1KcBJHeZ6nZsn0VkN6Sj6FYdBrdTraIhf/TMlAXZILR9pBHb75pTaW3Ocwbw780zvTnNXm0YGLW3bxc3m+cXsrP7w7jZ1I05YTdyvdLkJJif2XqylZfjxuTokposn+0ictDfSlep2RSo3JGY0pxZCSW6K/Lq5YMilRvzQGaB/U4KDor1kTDDzHZ8NOIfpHr39L/Jq0NVasTzE8UCIvx655+9WFG9+NB9qB3c0AnHLAg/YBxpdj4aM+2yMNACWDEnd2wkyT8VmP8RkoZHTWbqmjG8l4lp+MwgiYZLuI6N4kwFU9vpHWTIQG4mqjzjwLX9PRVXJRQZMnl2xPiBenrmI/uctj6QYkMorbUzFh6CsZfiqdVvXiRCJJfUisBBSyWQVAGYBZrtbU8Q8lAWHJZO5IIKfY0F6UKohUBaLa8dOBoarEOHJqkccPv5JmfApWuRX+598s2FDB3y13YcgwRa7+WSf3PdZCS0Fi0boKgZRKR0IMiXM1GUUi7QS6ulHV7OvAV6Syqet0DwxQqlY4sSPF8RNsar5DX83B0H36qxncUD6H7FM8ci7e6wYY5OdHT9XZOejTN+gpIeqhbFB8oko0Fe3QG1IAOhsAlJWPEbnfUtSODOPprfPA42lSSUnBn8YuH/TmZJJCSDFrMruzih3YnDAliYXBhh0+aVvqkp4y4+P0kOl2QL8onlXRWTJODccJ1Wma4jo9x4lqu6JTtGzcejWSacWWwSkNYhaKcZeSDCESaxpN0heJg0DdDXySmTSaaWKl8wyUepR1bC0UVbYsXGK1XlPxkhvq9OwyMDrEb/oUU9GFy9gmVSdqgtKeBvhyqYDvf9HmFWf4rLp9mH99o473YIVaf0B2Kmwb6eSTP21nS08LE1s8aoFLEMTzbQzpVRHb4CuRhegW5T2KRRaplB7o1DyHrr4BDKfCpbNyTCtIEz4kzSRBWlpRXVLGMD21NGUvFekd1UDofZZQaUANOH6mw7ItOYYqfRRyEZUzGl7EOu7urXD/6gQXX+AS1A9q2Wzcq9IrstJsQmRrE072W5L5qlnIin555kvVLd2Qme26GrPr1TxOnZ3AKwf090fN6CptCAPyOrTLUfOGADCy71LJkIkJQhCLq5WlACjvzrIxLHvvjSkWsDzST8Ibh2HlIz5KFUYi8liBVGJAw8BO2Ti+HD5tsL2vH9OwKaay1EojmLEUTEFWg66+AL0aghOSs0JSesgVZ7Zx/e09h2UDFfjqkEuH/ODqFBecXqKyJWDBeItwlYsz7JOdofN4Vwcfv6mVUr2FjrxG3ZX3aqsMWW7IfbXYEE3OLBbwxR4radlUq1U2d++mw/S5eEELHRnhEUMsO9JBtgYWdiIgbQRkrSo9FZ9+J4UXRBa0UfmQm6ol4zFngs7Pb5FEKFJgHooJbnB60eCiUfejkeSOb66EFOMezoMQrVkaa7fpDA7X1V12RNo3CWj9gOntOqnQojRS5VWnGtSHEvRXJMt18AJdSajE8pbjQrgeFXXRwwBbAm5xuQLCmGxWpTnDxEwklHJaIKn6moZHCKoudkr4vIiq2cexyWMMkplsdLBNtYoWuDy+vYtUJhPFgPWakpz7oTTDC/2lsaXHoVoOydbA9h0uON7ktPkG197ik8uObhlkSaOTcGli+bLpkOs/m+b8RSPUt4Qkd+uEO0OcPQHpBQaP9o7j4z9qw/FzFFM+jhcN5FQ8oS/18WgESSSF0nF9OYK2pqKKtJ1ioFpizbatzM9ZnDsrTzGh4xsGWTsKYXxXTo7SSUts6BikTI2c7ZItjbCzmqHqi9pWblb5f40T53oUcinuX1NSZ748qRdU0yUsHl0PrzhP4tRDrs5mAIpK4aClsGZqbOm2GCnXKBYeowYLAAAQAElEQVQk0D+CBETuHJl6IOPbwgRdXRVecqrLioeqlEWDZohrcqk4UseMDplRlRIfijOn0TZ7ASt//guSwgWqsC6q9Sp1s5DQVjK+QYQ7kkyshjsyTLpzkpqoINlwIBlxHKsIWZ0qTsCpj2A5dRxfY/223XSmo0TFTthYCRM/dJUl9E2NHYMOg3WdrGSfNZO3XZCmr15/kpk4Uf21NW/RP+SSNOGHn8ly/mlD1HdpmNsN9F0GfVs92o+HDSOd/MuP2nCDPJlUQF1mGUaFRPW5JCaVDF4AvfeoCYn/dJ28nWTn0ACPb9nIqR1Jzpmex5KbUzdISWisep51QpVEaKSlB9uwGPGFbzVI6DL2rsKOssuwk1SvKq87pd3n4Q0Bq7aFpOzo8xz6GqvBKjyxTeQw0U8OETCqkK/ZBUe7NYrdtK1Y/nTEBHT01JKViaV7ZK3GsafYDFWrVMS0S2VEYpggOlgwEOWzLgw7lIcGOPXSN7LinvuoDA3gqXgvpkDiIUSabinZvfreSuLrJuXBXgocFU9JbZDS0YULTItMocAjSx5laj6JnsmzdmsPx0yeEwlWpUUzDKnXJNbU1Gjg/qrEgiEMBszrrHLqURpf+FVkXQ/cOCn7DZU83njxONZvqbNjV5nvfqaF808axuvW0LdrhAMG9y01mX+MT1dyPJ+6ro26U1DTuHw/SqaU5wg8JY4QakkJYVUSImCIpnllUym29vTw+LbNnDUhwekzs9hSHtOF+1SybmXRLFV7kPJjdHPLVB1TZi7pgYr1kmZAS7LOYK2u2mEHa/Dbh1weXuuqa6Ys71Ne42hy2FM8sKUZgDIm5ZAAHOt6pxTIZRLVA094XLQ7hVOT1keJAaIDpbOaRlFMvYgjpZZpafT19FFoy3PM697Ebdd+XqlXrKQdiVLVRFQ1XxddJEYS5kkpzU5S6duN79T2DiraKyQSr25aGJkMd63ewCtPOoZELWBX3x4uPKlTleAlg6yKRRb3LO9FxACBTl2erBRw8rQaScOkf/Dg7la55oPDUru1efMFJq98dzf/9Y4srzu9jLszJOwFu5zgp/famEaZo6a2828/7GTPSCuZZB3P0zDF7UoM6tdpzaYUr1equpGuUQCoRwLdfCbH4zu3KPCdOTHL4mlZFWRJpUl6XAR4AmU/jG6ohK6RSFsRxydDnlwZvOSSkRvdg7xrMD7l82CPR6laY2JRp+ZaKu5sDIB6qvUkmNGaMdfYORk63rg6z9qKelhCSnW5uCHb+j3uXyku0cB166Slz02TwjckxYOKYjkemTvihPQ9voLzr7yCB350AwP9Q0yeP5WgIlRLlGAoRyW3sdK0iUu2qe7qwxnqwy6OU2W8hjNTlRGxBprO5p2DDBwdMlLuwwgCJra3RSRtGFKtVajV6qpyIHSEkL7SDyKlGVvuGtNiz7Cqge3dN6XVc2BSW8B3Pljkc9f3c9HJGh9+jYffE+B1aaQq8KtVae5e089/vLeNT9xcYMPuHC15T5XgpGIjsa7j1JhSzBFqIpkfVAyA1KglDpTEw04YPLplI49v3czLpuQ4aWIGLTDIpGzGZ3RsTU6NCthTBcOr05lPkLJsEglTkfqimJHYtO5KF6BONbBw6zVG3ARdgyPKCc9tsVhXaYwxHjOQpJsBKH2bz8mSu3GgLKM86nTaOnc84HHWIlGy1KOMU0Vz8alG6HheRPZ6bkD35o0suOpKznjDm3jiic3MWHQStZFtWNK1plnRvaViwniTLI1QNnP3DjrbJqG5UquU4c4NHUZI6NR5YlsXO7p3sHpHLx3FNlozWYZLZWVphqt1qp5DIREV/HKGTiqtwbDQOiF+W5qdg65ytw0XL39K/fWr78iQ9TW6dgV8+R9SsKeO3wWpks+D3a1cfVMPX//7HN+/r8jSrUXG5QNFk5i6qVx+3akzuS1NMZHmiZ4BksmkIsYV1yl6xVSKpevXsHrrZi6YluPsqdJCaCjBxbAbsKOrqkqLerbIzl09vOWEcbTmpP9ZErlGOBSi+z62YZD0A1KBh2bp7Njtsr3sMDOtcUyHzbIn4n6asVuJZgCOXocZ6yUmXNfoHQlUo9G8doP719ZZODXLuJxFzY9KbQp8itUXlyzkmi7DURna3QsjI5x55WXc//OfUR0sKZ4uFEWKiCQa8UlcKxcNo2THQ11b6Zh7HLqRwHV9lTUKV5ZKJChXqnT19LOlq4d7l69k5qQpURecLyIHibckwZBT0WU2TIhty5dBqT8gNV7kSRo7+sQyRqiXG2yw5PP+VyW5ZJHHfQ9VeOfFJpONOvVtFolyhW3VVj78/RKL5iTo8du4cVmOtqyFI5IpAZ+u43oenfk04wodbO0eoJhKotnC9UVF/kwiwYptm1m5YSOXTstw1sw8u+oaOwcr7K6USaSSzG5Pc9lZp/Lo9hIn5ENmjiuqA3ZseR6JH8WiqxMFTKyEDKDVqPoump5m3ePdaiNfNd2kWNTYUw1IxBTOGC2Fved0zJO8dwHgQCmgXJeRbgZ2vc4jj5VI2z6VatTzK3GKiA9UkK1H59nKIXo9O7fDSJlcLsWxp59CZXc/hfZ8dMK56t+NR7TFNU5DT2CaCWqlEpU9fUqmbwR1Udvz4KPLee3F59Ozro/qcJn1W3axaXsvl512NFWnThBGoz8qlSq6jOkQq+yLYCDEr+ps3K1x3HST7Ttddu9x1CBLFV7UAhbN1vm0jPXsKrGgLYlZCvE2eZi+Q8Vv4T9+Uid0HU5eMIFvLs0qYaxQQMr2awZV1yVnG0zsHE/vnj0kkvI5ZG+iEz+TyTSrd2zhvtWP8ZLOLNmsyY1rBsinU5wwYyIXzZzI5M48U1tyLO2q0r9xKeceN55S3Ve0jSJjVOupj2ZGanGVI0sHnWmxpeSztafEHFPj8pck+MHG6Miz5LPQgNUA4HPWYS2WYrAc0FcL6OiU0pLG1uEKw6EUuU0CN4ozJLMTAWkYjarCTups3bKN3u2baJ8+lfZx7XgjZTxD5EsWYdzJpcZHqDs7xDKkUmGo0zMHuzeSEvV0uYKVzvG7O+/h8nNOp2f3Lkr1Mr9bvoqMbjOxtY26av2UOEynIlygpWNaBn7NZ3KrydYujUHV72iyabnGcMUjnZeDczSVSH3mr5JKOV2v2nQ9atFuVrFbfTQ7wzW/8Vm+qcyieWlW9GQZ8vIkTS8+ONqItI2Bw5SOCZTKYuENTKn6SHYmL5nKsLG/hz8+tkzty8bBCloiz6UnzeGU2VMoFAsYtlg0k11alt/+8Q5ePa+oiHbhEuMIJdJOKs60caCPsA4+2VSShx/bwXDN4ZWzdKZOT3Hv7SMkRIk0tuDbT5J/UB/ds7HEfYhVKVclAdGZNFWjJsoKqWf6tgp41eR5OebVCqX3XQkqfUPUHRa7u/pZt2I5HRM78D1T0SaiVkZJ72UjDQLfwXNKqmivp9IEuo9tWlR7d+PVavieQ9a2WLFmA4+vWsnArm6GHRkXUObYedPJJJNUHIfA8wgtk6HyAAk5slRJ1AOm53I8tq7GiYsjvmvl9iicEKVI/6DPO16qc/ZcF/bAps05bn+gxDsuCDFDmx/cb3HLshKptM5GN4c7JNmqQxBIWUyVm/B8lyktrarZSMIAJbhVFEpIIZmkr1bh90vvV2DoSFu87pTZXLhwEkndVMeZOUFA2rZUr8zXf/g7Fk80KWYyuF5AOmE1SeWj0z6F2JbwQmJHudG2V31WbNxFDpOLT7FYNyTW3iedjiZRjOFymgFYi/9+Vnu8pMNeDoeR8s7qLp+r5svQoGgieCZwqZgmOQxsUbXE/eNCwzieAMDHd3yWLlvFaWeeiJ6eoA6cEeu3/0GJNqXSCFYqr0QLQp/IRpf7eqn3dSm5lu1r1Mp17lqylFwqo35dbOW86dOUO2/UVEPXZXBwT1RV8X3V4D3Q67K7XOWiDpOwZLN0s6PSXim+j8+HvPfCFAyUCWrt/OjWEnM7wcrorNme5bt3D6FnArYQUghyjPNFueIrUZyateIHFLMZ0uk8rueoCoySVIXSBCRKbbj1oXupew6nT23jb86az4R8lrqIZJM6uVxauepxra3cfPcqgl2bWLx4FkOuNFYlFLUkRLZiREMvUtHo0h2oK7BbWYslj+6kXHU4ZpzGOWdnee8NUp0K9xtbPEar2gzA0rMJPFXSKXuc99JW6mWf3ywdZPVWh5Yzdca1afQM6XRYId24GGYC04nNvTAqUhsPE2yquKq4sWLZKrp37mbijFYCO477FGUiyYpUw1OKC6z09pBta0fTxbKGdHf3Mn77dnId7Zj2AC2FDHc/+Bizp0ZdqBNaW5k1eWrUVyw0h+/TUxqiUquSswxqbkBR09jcXWHWBI32oqHiwMe6HNIJnXLV59LFKeZn67BL54G1AfducXj5fBNqab59b41a4FMVjaGeIZ9K4riSWcrIDx9PxKNSkM8WVAhQrdUoZDPRzSAxaNLm1w89QO+eQS6bP463n3cUI7WQWt0nk8+QTqXI5DK0tuZZtavG0j/dy9+d2MHmXYN0G0n29JU5d954NXipQcSrZE3csqaTs0y2DwQ8um4HOdPm5acFVAyD3y0fJpWMkpans54kYW480UgzAKVDSdaov6b0Zc9c9hYJFTWNXXsqfOadRe5YuoeV6wPMQpKTZ9f5zYMe7bZG3QvpS4b4hkZNprCq1mAZ1etx8qWXc9sf7qb7ie2se2IbE6bPi8/6bVQ34pPdfI90oYWBjU+QGT9OKVzSboU+GazzxDoWp0ICt04xYbJs3WZG4iPc50+aSso0KbtSUw3UbOj+oWFlBTXLUIS3DMMUC97ZYaLnDR5Zp7G77JPP2arqcPnCEBlG3bM1xXVLSgwFATnd5KePBvxxcxUrbbGj4jNxXCE659jbN33AdV3aWlrVzMLtu3YxRW4eacByXZLpDPesW8Wa7Vu4YsFkXnnCLG68bwezJmQ4Y94UjKRFQRrs2zuo2Fm+9aWvMD/rc8fOKscsPof167YyK1Mjm0wwVI9IeVGqquRDkjf5vLkst969Bq3s0JHSufyiPNff77N72H+aJdjocYcxsm+oGYB74r8P7ElWoWI2JVbhmafgau5zymD5mhopq8TX35PjnV8eYttgmkWnWfzmfk8dOtMi85+DUB212OsF5ExLzfyrjjgkDZv3f+GzvPPKv+Gnt9zBmWefQSiK6KQcpSRF73hwneeoUWxygSu9/aTbO9B7t9Le2ckdy9ey+IS51IYHyBmwec8ge9wo/J03aQrlSkW1fjqOozi37l07owOuFbCljqwzoGnMnmGo05v/sL6+d7OntWosGh8wstHklyvg4T0uk5Ma/cMpvr1qENfW6ZHpBYatEhqZMmDoQhTLjeeR0i3GFztYu3UTE1rbyaTSVJwq6WSSDX27eGD1Ks6c0oaVTfGfv13G606ax+nzpijZfS5fpCWXRfjwz37vJsbJjX3eubzkpWexalsfmQeXmZI9WgAAEABJREFUcN5pMxgs16LrKFSXUrtE7amFdJJHuiqs3rCVrGaz6HiP7IQU1905EqlnnpYGLwKNTI94itXfDECZ1bG37baxoiO4Ak45ymFcR4b+QU91wD8TIMpziaToJ7e5fP59Nn+4N8Evltb4wEsTZJI1Sr7IsSQ28ugJQ3pdOYJLNgiKBY0Hb/89r37Pu/nWLdfz13/7bn522528/vJXqYsX97xFYgcFwgArk6bcvYlEOqkmnk6b0M7d161n444h5k9qi2XqMFSuMKW1lcmdnaqjTGrR1WqFehiwvbdLRDiqWiAbM+Ro5LM6x8/Q6O81uGttTYlbpbS4aLJPtmbz22UhS3bKYdohE7IJ7u/y6S8FBJbBSCBZpkzmEuvnEoh4NAhwHJcZUyewaucWNNdjXEsL5XoZS5InAu555GE1lmRtzyBDtTr/73VnMHdCgVLVp6V9AplMVr3npY8u4+wFHZy3+DJaO6ewqRZy01e/yntfOlWFEGpQp+yUYn0b8rQQ10zx8yUrmWRqDPshr700za0PhazcXKeQF+7x8C+4xJOaVuGck6SfRiifQxIsol/bCzgxh4OjiVJV0V7coPR48syXBNJC4N653KXU7fGF96f48s0BjqGz6DiNXy0NSOQ0MoHPJJl65ViEmehsjpakxerufn528y956zveyI+vu5bPfv4aZk0az0nHL8RPFuQQcyW5EtLY0HzSmRyl3ZvRrBaVwWaTJv3VOtf/4UH++29fSb0W510BnDRzLrlMFmdkkNLgELZhsqWvl/5KhY6koQhpoY/kJjl+mkFHweDnq3zW9dRJZyw11u20iUkeeFTnZxt8tpuuKuwPeCG7+kpYCZ1BlW2GajyaGowUN/aX3Spt6RyDlTLbdnfxsoUnUiqXI8GpabHkkQfpL0Ujgc88agIfuORUldVXApsJ0ztUDFcrV6hVqpxy3DG0ThyHZ6QYTGT49Cev5nXTUiq0KDluPOswCllUUuH7tOQS/GrVLiq7dlOwU5z+kjrTZ2V480fLmNbTL7w1RCuOGkMx6mpo/ncfaAH7YwDuEyREY6soFk2OmVnnzmUaOeuZWcCoXyBk3Y6QO1YYXHLWCG9+mUWt7PGKs5Pcs7yi7hURJbYaoWoMqokaJIjm2kmy/I0f/IiLT1/IwmKOT73v77jz9tsZl4HJ844ntHPoeoLKnl2Erk26pR0z06KmoBpWAsNzmNbRyg/+uJR/uOh0KvFJ2vlkghPnHaX6PhyZmOo42FmbNZs2YMZePWop0dQw81dI61Zg8sv1ajI1NVdnXtHhhFabb/y+zM7Aoyy6RQ26XVf1kpSQRqsAW8QFhq6ULRKDuY70drhKf7hu2yaOnzFbjQQWgliy87Xd21i5ZYsijt99xlyuWjyPkZEa+bYMkyZMVM8lwlMpzbVNnUE636kqP21Tx/N3n7qWKW43J8yYT99INWphUC2OsZZQ5vpZBptGdP50z2OMz9h0133e+Lo0v1phcN+aGrns07N+SnDsBbQWEyycUVfkXkzj7vew+O+dDQA25gJ2xZ1xewEYSejByNl0FCsEfqSgeKbl6KhIr/G75SGXnGYxZ2JdiQBb5mc5YZrN/Vs9rJSnNGzS8D0k8nspmOuQTid5bP12vnnTL/jQVRczIWXxmgvPZ7h3JyPdO8hMmUtopUkXO+ldv4rEMa1kx01lZOMaVX2R0GHe5A7ufmIbtzywVo0wk3Xq7Hm0ZjPsGRyiXCorNXF/eYSdXdvJJKQrLmpdHHF0TirqnNpisWSVzY8eFKehMzEV8OOLU9SGXdb1it4v6lsWRU5d3JtmMOSL9jDSYEu0KuU9JTRwPQrpDJt7dlJMZ5jY2k5/ZYSOfJFq4HHX6tXqPV590Qlc8pI5bOrpo619PB1tbYoSkSYhO5UlWyhGnKidoG3GVP77azfir7iPv7n4eHpKFWV1o/4RyXijE6VUApLK8sPfLiOn1xmopFl8ssuk2UWu/JBY4Gfm7wSwtm0xsa2uZh0f4lnE/XQf2Be8KZ5mPorY32Gm+EXFHD1zLkhuJun/vXMldPXoTLANXETRMcyZi5I8sAHMtI6hB7jSDCSEtKFRDUXB6zMloXPNj37NqQvnsmjuNDUIL1dsxa3VKHdvJT9xGlomS7JYpGvZUsbNn8OQ7+JWy+iWwezxSoLG9297gAGnRtY0OfvYYxVvKH0fYgVbWlu472E5a9lXShxpIVC2zvH4+9MTpNvrdDlVrlgEW3tC3jDbYlpg8d+P+Oo4Byupk4nl8bJVtVAm7sf/VoyCoFPKbhG/N+JWGBkZ5tQT/j9z7wEnV1n9/79vmT6zO9uzm90km96rBELvoQtIV+lNEekoqEgRFUGKdClSRHrvJbRAQkIK6T3ZTbLJbrZPL7f8X+eZWQgYFBF/3//15SswbHZn5577PM8553Pen2m0xbrVrIsozz9cvoRYIsY1B4zhoMlDmbF6C1NGDKS6skolRFKqCZRFCYWiRQYOVA5o4NGXZ7D6lWf483HfoysZK0i2+sgF0mmSaqBg6aIl/OPTzbStb6ExGqBLy3HOKX4eft/h42VJ5ZL+n7ofKAm/BYNqJIkr8oD/GdGmFbffjq8G4OodfVN1YtAtxgyWL/OgU0A/fJurT0K+odXi3SUBThpv07TOYNhohylTXEa+bdLUlVMMEsFoCGwxik5aJOcCUPQYbI1lOOePD/DCdecyoDxKVhMujIGVipGNdeH1BiitqSXVtJqO5Usxw37SiV6yuTx1Ea96hJa2bVPMlxN235NwIEwsnVQH9Gi0lMXN61jdtIHySAkej5eAN4hhepk60MOA73lY4s8ybWSaI4/qxjRyGMkcq1Y4VMU99Pd4Wb3Oxsp7CQQd/IZNt+UopbXyL5aH0JIQEDWQq6gMPT29NParozubwqsZ1EXK2NLVybzVKzhoeD12oJxL/v4Bp0/fhfp+/YinUmr1LK+qwVtRgeb14dU9hGtqeOOdObx62x2cu9sgZq3aQpvjw+g3mKZ5n3Lszo2FIfN8ntKQl9lbYrzx4SLGl+ms73Q4/Ac63powf7oqhkfOD9/inFUoG9kMrs1jlgaxe1JfN5C0SThjfWiOvp+0csdgIsGow6A6L8FAirzz3wIZZe7X4LlPLH50oI+WGTk2bwyx7w/h4L1z3PV4AQUnoy+dUsEvPsGyCpl5iyOmjWP20jUcfeWdvHjt+dTVVZHXhVmnkYmJoWGQYMBHsLqK7rUbCJSVYIhFQy7NwKooUY98X4fJAwYyceBgemIxPD4/4bCXWDKBX9M5dr+DCQieVwSrhugTpW/q8vAcURJLlyZLwNvLyAFppo5tY/Su3YzYK8vZHTqLV3t4Y5bDax/ZNHXrJA0LXVqJRSJrRjDBCpGm4WSzKuiC/hCd3d0MrO6nsu+5a1eq48rClk5WbOvkxpMPYbfRg+iIJzGDQSrr6ghHa3B8Mids4PWG+MerH3LnTXdw/LSxdNYPJTpgMBOn7M4tt97D+H5hwgGTeDpPic/PNtvL316ayRC/QzxrUlJncdqpEW561mV5c45oqSRe3yIACy59jBwkZ9zMjm/+l2OtKIorXKu+thSTh6ENBhWRLB1xOU8VXIu+zSU3Mmi6fLBEY0Wrlz0Oh2suTpC3Akzf08eLH+VY2WITCrq02w5Bx6VC0XUdyhGOdJZXbvgF1973BGff9AA3X3gqg/pXoXl8uFaaTEczWlk1vpJy9MAmnFQvXo+PrDekDHZ2Hz0exwgyZfiQos+FTNLZ6jxVHghSM2IcyVxW+dFJgiBnLfnZ0hLzC+ZCgD9ugLwdYcEaWLCmnrp+rRw4uYVJg7YypsJh/A9LuPgUh8deTnHHywbLO0XqXrAgk5WvUECXCUEhMJTRk4yrwJD64/rNG9nY3qaOK9Lrvf3cw6kOe9m8bRsV9YOpaBiALxgEQzTEAlbKs2rdclWtfPjxe+hfWorPNNHr6/nd7+/Es+oDDjpsEh3xHD6pmwZLePCZTylLxikt87B8m8vll3jYmg9z21NdBIOFqse3uwrtq3FDlTP45+rIHVxLdxSAzcVEZMCXEhFRSeQ1qipTjGj0s3leAaDzbWaT1JyxBrVRl/Wtee58JscdvzU48ECNWx5MsaE1wPSdo6x4sUuVPDy6S9zWqPfrmFmHiSU+Hliymvc/W84r15+nznLvvz+Tow/el9JohEwupYwFQ4ZBoK6WTP0QNixdQXN3nNZem1TKZp+dp+H3Bsjm8wX3pbxF9YB6whXltKxfT+vGzeqwGoqECZsF8aYMqMvzls1KnbBQ2/IagiuTOl6Ira2NPPhyBVPGVjN9XAufvpegw/JyxqEhTj4gz12v2Nz1eo6mHpew38BnFFnXulhw6uTsHJoRoDObZOXmJqy8xeTacv5y9uGU+EziuTz9GodSWT8EPRQuCG4V6zCv+seNjYMYt/NU7GSanJRwKvtx7Q0PsuDx+7jlhF3olDamVycSjnDPa8vo3bCJ0VUmn3XrjJpqs8+BYc64JkdbT55oSYGr821Wv5xlUFmaZNywIGRTO0Jz9L2yqC8k+gJQuSQAy74agHKpD8uvs+s4l3fmSP/y223DEsxZS6MzozF6kM6bs5I8+EiEU6b7+fCTLI/MSLPnMIcJNT6WbRHqlMG2vM0A2yTsyeEhz95RnRsefoHvNVZywu4j2dLTqLh5ViZF1GeQScOa9R1sXLyFTZu7aG+PK2WLnOcE1GNZNvGcSKXEiqDgbda5aTOBgJfdDjuE0qpqVsyZx+KPZpNNpoiUlqh2lUAsFfxIptH6+pJqbjZPyG+Tt/x8uLCRjdtCnHrwej6a2cn3L7I4fn8/lx3t4ZyDDf7wRJ573s6rGmdJQCwTdDK5rPI6lnZjR0+Czlic8RUR7jn9QKLlpWxJpqmvH0S0so6cnBvlXsjBShcQk4ZHFEBoxDZtVXMegYGDufovf+eD+2/lruMm4uSSitdcWduPJz/ZxKLPVjGsQmd9RqfTcLj3Zz7enyNksi4ioW+39ap7K/POKRg/xMOQ/inEXkpxxb/yZcUe8Mqvwon6SjFziyj9LzP2VT1GY/fx8qQKZfPbnwGVsiSvs6nTZcxAL/OWOuw7xOXMU03W/sFlRVOGqpCrHHl6XJuE67Ao4zLBZyp/uNFhk0WxPOfc9jSPXXkKw2vKSGfyxDpTfNYWZ2VLN109hSa/3+8l5PWiCTNQ04n1xogn09Q2DmTKfvszcMwISsvLFCVr29r1LJg9G7e8jAO+fwTTTzqOj158mY9fe0OtgCFBdSiDnC9MsZVg1vSQzbpKWFAW1Ni4tZobHtT52fc9DK3p4NKbbV75KMjPjkvzh/P8nLqvw0V/zfD6avD5DEyvheVKxqnR0dFNbTDI6QfswiurW9g8cyVTxgxk4Iix5HUTvz+EKQgSdU8Kt0ypu8VeorKcWD7PBZddy7IXn+ThE76nzoZru2OMaCjj8Y+bePm9xQwrM0hhsqTL5eJzXcW5g44AABAASURBVKr6lfCLa1KK/+ITS4pvqQyVz1cIDTuN1iEEVo/QunbIBpTga/0qJb8vomb1fb+vBo1IYicO1+hXodObkBG+b1eQVsutIlfpzF8rhlt5NsZgz11cLj7Tx7W3pehxdNK6q3R6woZZkbSVTGuADCvZFruWe3mitYPDr76Pu877Efl0joWrt2HlTUIhH+Gg//MhesXBwyAWT1I5YihHf/9Q+g8eRMe2TpYuX0bTjPV0xhLKzsHn85FoXs9Pzz6DSTtN5cILL2Ln6Qdy3x9upHnFKgbU9yefy6vShiKQqoB08RV9SKS+F/RK1lvODY+bnHsY/P36OD+90eCq+yuY+mE753zf5bXf+rj1mQx/eNWiM27QUGWq1lsql1Wkr6ufmcGAylIuPmY6Bx+0B8HKOjymFzuTVAxskQWpQfxAEF9ZqcKCPPHaB/z25ntp29TCBcMCvLiig/fWr+WwUVVsiDs8+/Zi6ss1VVNd2uVl3z1y/Oj4CD+7JcenK1OUhoW29a1ir3Bf1VPhsscESUBkusfa0a2nuMh97sr6VUX0Z8W2XN+c8BftlTxUVfsZOyjNO/P9lIaUjO/bvdlidi2r3KxVDmfcY3NFc4gf7RXg3OP93PxUDx0eh5SaWzXImzbL0jaVYYNe12ZrOk9jaYThjcOZvagNjyZI3RBVJYHifHChxtZHccg6NnuecAyNwxuY/eYLXP2Tp9i4dBX5rECP1ISl0qOJLEHaT24gyCtvvMPdd93Dlb/5Fef/8Roe/PNfWPLBx4wdNoRkWsoLBb6erss5Mo/fJ0V6l2Q2h1fP4YmUcNdrQznv6M3ccck2LvmLzZzmSj6+qZejd7G47Agvh091Of3eHJ+2moQDWQXarI9onHPYQRy59+4EIyFVrE52tik/O+mSSOlG9/iUEYyTzzN34WKeeecj5i1cwfghDYzcfSqDRo5iUUsP0Q1P4M3keeLDBYyoMAnoDhsTXiL9MvzukiA3PAJ3vxgnEvrvgk8uOSuXhH3sNDL57zogH27/4vYroF5sEC8E9v6qU5Iyqfal2XcnD2/P3SH790tXn/T7C3fF7XhLxbcir5cETVp6Tc5/NMPtb+Q4cGiYugFBtm6JqyKRbDEhE2IZh09iDkY4TM2wEfxw5CiqSkrU1ierkiz/iqQg5IBilimrRDaRxlcSYOvK+Sx59wWCfg9H7roT7RLUzZvYYlvElTG1wmCTsGySThJ/yMOWzi4uvvASXnj+BZ5+8imS5Fk+dwETh4ygp6dbDT1JICpL11wWXfOqc6XU/eTRKQmUcPeLtVzygxiXHt/LpQ9Y+CIRHv8oxaKmJDeebPDB7wNcfG+OWz5IMaq2jO9PG0NXzubFdz+ksbaKAQMGUN7Qn6h0O0TraBbgSiJWtTJpasujXH7u6VRGK5QFA/3qeeXN2bz1+GVMLTV4c1ETA8JCv7fpzfnpJs8jv/Jz/zs5fvWgTVjcef7LQUvpFMWSGntPSjKw3qdomzuQ7vXlGZ8U//1rrbpmFAPQ3VE55rDdNa7/WwbLljLAjh8bCYR0umDj6vPpamBH4TMkc1N90EL0uW5WZXEFYaTJ4haHz1q6C9J8hB0t/JLCeUtKKQOHDGfKyLGUhcNkcjl6EwkVAEowL2NuwgYs8poV1SqdhrCfaYcdxvCJE2lv3cRHb77J+++9zaaNbcQzEriOWl2yijekFeiruklAykURD70WfPjBTKZO2503XnuFe9asZXVzE4NqaklmCs7polb2mCHFFVQkuLwMNckvlcN0I9z+/EB+c0wT5x0Y4/Y3vQypCdPSFeDk21Ncdniam88waawK8qvnYryxYI0Sjg4dORB/aZBsPqMMFn0RoXzJ51gc/BRqlT9Ev1CkgKIzTJK6n5t+eyNP33I7EyMGn9p5vB6NjGuTcn0s67W4+9c+3lthceEdNsFAcTT1vxQ6F5g1cOjuHghlsbqVWu1LIVGML9lhN34h9NuxVdfbwHVfHdVUIG7xZRuWY8KIAJ8skadHakZffTMukbDBlAl+9t41yORxVfiMAKYnjO7z4Hj9OMp0IYqljySf95COzcbqfBs91UUuq2PkXLZ0+Fi60mLTJpdkLshOo3ajoape1bvS2WzBv1cKIlIiUeOeBWyEEr/qmko4QrXV/Ox3V5GKx7nrD9fzxEMPsVEG2Yu/j2jjpOUpOX3YEFCkRkJEsSKZNzWqNJshQY14xMuSDes47PtHcNPvr+fuG26ipLRESaqklyuqEimpaD6fWuctofhZecUsDJAlkanknnfyXHWMzfr2NO8sNikvcejJlXDBYy4nb8hwxSleKsrh8fe9HLr796iIBimpaSBcVlrg4Aitv8gD7BvAl9/XE/CD4WXGgsXc8Ofb2frRp0wu96iVXIJAxr5c3cuKbRqXne2jKe1y7m35ghGj9h0En/J50SkJpzl4V4/QBIrs6S9d28fW5+e/rwZgXyjJuNXaIrT8S+UYtQ0HPRyxW4aPF0pm+cVfUkR3oXXqLn5JUHJ+tq61iUVWs/P4HNUVBtEyURXIkxyGnAmeJgj1h1AE9KHQvhDSqcKciOjvLT/EbLq6bDY0fcKi5SVs2txAKtOAxx8i6BVURKaIpi3I8mU8M5HKEO7Xj1N/eQFPPnQ/t1xzHZu7E6QNnYw6uylcqkKsbb/Ql5gGVcKkFnKpYytRRNT0MNAr2aKfT1av4drfXcce03blg0/nMXXoMLqsPLWVNcroWsojfrmxOvQmkipZUTwWLUNb7wBenpfi0pNaWbghTnumBL+ep7IkxL0zNTUIdd1Pwph2Nxfc+xJXHL0n5U2t1AxppF/DIAIhkcU7Sp0kxwwZG+3qSfD+/M94+Pk3mPPJAupNGFct3nh5pBWrpj90L0u2GfzkeB0zAmfflimaMBbmr78Tn5ekxR6TfIwaklENkB3U//oWs9eLf37+k7+6AhbINYUvPP+rwHIV2bk8h+xmcu2DBaVMAXXmijcJmUwBJDlkbI6D9mtnv509TKwDX16HFp3kHA8dW5Pqg+tMZmhPLFeWCzlpdXkDBP0GYY+PMp+O5TNJ+HVKqgwqq20a+1tMGdVKOr2N9ZvW8+nSalY31+G4VZQGJAHIqdVPBpfC5VEOPfkYLjn/Zzz8/CtffAZiz1A8u+6IchyzHGKWTbXHYJhsT4bNhkyOKdEyGl3hpLisWbSED2yXVLyXPXebSmtzizoeiHwql8+qI0EgUPAsSSaT2DLxJuRSUVAvHsjwuh4u+kEvP71PaGMBXCtLbXmEJ+anSdyY4JafeGnv7eFPr87jxlP3I9HdTay8iryh4w8GCfqDOE6WfDZLKtlLuCzAGWf8kCMPPYTnHnqUrq3NVAR0NOneGF4WtmucdLROpF7nJ3elFPvwuwq+vpgQlMiRu2chYGJnhKD6pS/pW8TWbJcBf61jet/beq4YgF8ux0hLLAVjx9gcMNXlhQ+9REIOsZiUOhwO3cvLz04z2W+8hqfLZOuiPDNf1FmxUmN9h0NnKkdrzqbLMUhaBmknUHDuEfKApE6GIMIMvJo06zOkxelHVjZdhoA8TBhksNsEk913SXLcQRuJxVuYNS/KgtWN+Hx1hLyiu7OYsOdunH3R5cyc9TFlpo+KgM2wCpOc5WN+W4qe4hzIF4t78TMqytS3qck9lwkRDwHT4eMt3Rw7aSBjzG5Fm09sWMmWhMWsVau47rLzOe+sS/n+3tOVallRFNDVSiiH3mQmUzzyZtE9IR59bwDXHbeWo3bK8Pz8ACUhISJYREs8PLcsSPK2Hu49O8iG9o3c/9Zirj/tQMU8lCGpnvZtNGXylNfWK6l+sKyafkaEd2fM5vXnXsRtb6Hcq5HOO9iGSXM7nH6Mh/KBOufdlVSOlip7/o6CTy08eZ1+FTlOnO4Vw+UdOST1LWIv9bX0+7bfHQVgX2R+9HXbcMHAyOWk6QYvvJ8lGTc4dFeTS87W2WeiCxsz9D7nsnGFhzUdHj7qzrOgI8+WbpNekf95Dfx+iAY0ovJ+in4VCrWmxJiFhEBk6z7XwF+0WkhlHT5aYvPRwix3PWFSW20wYQzsMS7LsdN6+GxtCys2DmHg2HH89tY76Vn4MbftGWLawCwl0QjPrzJ4ck6CWs1heEAIBK5KyWQVTzg6Mdsh5YhTZuGx67Zd5vXmmVQqYEyL5xe28JvDJxLyrqZpcw/9AwFeeWMGR+49gYOnj+Lup1/gkh8eTyYWxyucQllthb4q6GBbAEqGslBtjVfz/NxOfn54JzOXp0g4JUphlMvYRMMGTy4Lo92f5N4fR/nJw5/xyAf1nD59EonOXgKhchavWc0zd/2dRWs2k4pnKM1mFWaqxg9+EXHICKpt0twLPz1Rp2KQyxm3CerTi+c7DD65JNhSCZcT99epqc9jxyUP/Kcf0LcePtsXQtv/xx2tgH0R+gzwy69uw2qUIq1xyC45DtvdxxlHejjyMBnoSJGLgV3tJXSkw5hjHMZlcxzdYWO362zdqjNvjcVHKzUWN0Nzt0UCg1DQICBVdMclIzB0Oc/phir0KhsFXRIFOVfmMcOiFTQUKbi502bF6w6Pv24xbVSO4/fPMHVknMffWcmE5HJ+c7qf2vI8m7si3PV2jg/Xp6gzZbhbK+Dbik+VQp2Jd4mw//LQnHbZbLtkhcjlusyLZZlS4mVzLMtLS7bws11H84G5ng2tXexZ7uGyK2/m2at24ymthWffm8mxu+xCe0cXlRUyCqApMagwaOTJzZFVJtxvL69jj/E9nL5fhmufSxGNmIIeVxWBmgqT5xcHGf1KlrtOC3PcX99h5IBadm4sJZno5bCdJ7Hz2KHMmLuYGe/OZ+WytZSI07byAJCzpIljaNx4rsNBR/nZ+eIcKVG8hL87f+fPg0X1xbP86OCv9czrW7yWALOLr33pXeyIDdO3Cv4DuOyr2XChLSfGxfDynS6UZbBiFk7CwLBNjKSDLpXdmE6m1yTZa5DLaGhZD2MjHuonGOzfDzY22SzpcJjTk6NTYJCGTk54dYrDVyDyyzysiABEACCtKq8jBAIJSlGXaHhLpQ9q8ck6nblrHPaZ2sP+4+CYCj96Ns9bK8I8+kGS3lyeQeGCPlLKI5JMSeDJQV1kXAorqznUmBrlYY1+OY3FaYe4pqkpvRWJHONECb1qM4eNH8hBOw3jvaVrya3bxmbD4N4n53HNobUc+9CnjGscyMCyCtq7u6msqlJJlXxmAb+34GuiWaTTNbw6dyun7tXGYzNTrO4KEvRITqSjWxYV5R7++LHF5CE2NxzpcuY/XmDwxacysMJQkrF02iZaUoEWipB0bMptl4yp053SGVdl84ufawzeI8pDTwZY1dypqhXfdfDJcSyRstl7is7eU8Q1QBLQHcaSxM+j28Wb9U0CUC9G7YdFlfSXitJ9gSj8ZTZ5MTv0gsa1UyfbC/mcTnubydItHpZ2uaxMZenKZoUkS0yo7ppDpd+kn99khBc+i2doFz89AykFAAAQAElEQVRaoUKpMUdRF4sM30fI8OKRc6BW+G9yFlK/hasrl3X5FXwBUf8YvDIry8dRDf/BIQbmdO57qxPX4xLxF1pn0kkQ9K7I8wVZG1KcaGlza9iaSyzv0ppzFVNvdNBgdc6h29LosKAt51JjwkufrmXKcZOZNmaAwskl3TYWrM1z7FiHHwwL8uCrb3LFj49RlO627k5KQ2E1badYM8qjOI3P7zJnQz8On9bF6QelufiBLFGPV/mByoMmo0PeoI+Lnknw1sVezt65m0v+8hyjh/Vj5eZWtmxsJdXRS5kHGgM68ZyBk3Y4dITFpWcGyNZFOe0am4fealXjsKZU2b/jSxH6LZ3TD8tD2NlR7U8ueUWKpU9uF1tfur6OjtVXlP5rMQD/6Sq4c7p0zzVpnuVhczrHlm6HtoyuKEx2Lk9aCqCOS4+gzkwbv18QsUK6N5QjUXOmYMnQr9RDwDLozDpsSWYprSinPFrKinUb6E5lGVBaQkgAPWJTIA7qqr2iPNDVWxXcrGSGJUHojWv8+rkcO5dDKCCq/ULwKZ85kaUbLn5d0LUa4kCnF4mhstWXeTVKDY2mjFgf2Iz16ax1XbZaGqviFtOiXtZv2sb8tV2MqQ0wccwAYtk8vekunpwd55iJpby4ZiuPzZjBKQccwqZNLVi5PKFgSMm+lJpGM9HsGKlskNfnBThhWp4HX3VYE9MICGVEVn7XpcRj0JGMcMUTvdx7cYQ3V6zn9pdWMdSEGg8MjRaStZQLtSGDI7/n5+Djs3T6TG58yGbhmm4GVBt0Jb97opUsPkI3G1IvxzDx1C3MzXzl6vOcfrlYfFbOSN80APu+8Hmgqeii+WV8b/GwnhyR5q4/pUnpDllDWkTFqStFH5Yib2EgKCtD3ZZOxrZJ5m1SVkFyn3QL2myF9pcEROZD4wkOO3BfLjz3dP7+5NPMnLdYBUZtRYmSH6XyefUGlUmL4vgJxV4MqTXC3kJt6OMOhwrdZJRhYwpnsFh6kPcjb0zcvwPyyIqnhiaBiWLl1eg2FYauzoItGZcxfh0n49BmaaxIWEwI6Lw8Zw3Djpys6F17Tx6FZi1nxtIOtrV4OL4hwKMbNzLzs/lMHT6OxWtXMn7YyEKJCHEZkpKRrHEpZq0o4Yc7xzliV4frX7CJ+MVuQdb5ggBXDHxmrAvy7Ptpbj+jlE/W9dCTMvFpNl1Zi6BhkEs6VNV6sQIOmbCHTNhmwCiLhlSI9pWZ/wn0Vo4twqP56TEa0f42VtcOV7++kLz7X32vrwvAvmQkW1wFf//VZEQrlmTqJ2iMOhBefcmktsRWamm50VL/Susamy1oiVlstSXQbBVk0UiAmn5VjBgwgKrqSjweYURbtLd3sHFTC5s2b+GBx59h5fr1/OW239PZ1snNt97LJ7NmE/CYRMtKVZBadk6VOwra2wJ8t1AEERKUyZaM+LOmmezXlSWsBG+no9GScPCp1UjOfvKnjnwXSYYiXpN6r8ukEo0y3WFVymaS32Be2qXDctkooO72LpY3bWPKkCqpPHDAruPJZBbQvLmXPQZEeW1zmhkL51FTXkkgHGZZ03pGDxis2mrStguFgwoB0tUbYP5KkyOn5fjbe1lSVgSPJiiSXLFL4WAGvfzhhRx7jc1yxRE+TnkkRZstiZjOQByOm+Zlv30MEl4P17yW4a15Nk1b4mqHEaDkDlam/+qSI0s669LY3+Xs77uSqX3d2U8vJh5yjFOZw38SgGz3F+4HLi96iXzpUsth3uboHwspykOtWcay5XE29eRodXU25lzSfpPSwfUcPKiOSUPrmTxhHIOGDqV/TTWlYjcpjpQySiUtYidLoifOpi1bWLlpC6+//zHXXv1HzjvzFF5+9Hbefm8mf7rrfhYuXsthB01n/sK5bN7YRmV5BMuSSbPiXILkFXaeEiNAt2WyNmsRkm3DMFgbz1PvMajxu4SkcyPO6YZDicdRgB5hwPRkYWvWpDFgMNaXY13SYnTYYE4c1qVcykMacxY3M2lINYZZyHT332sCz781B6+dZf86P0+1ZHj5ww84dM99WbG5SVl/BU0vOVlqcZUAticdYfaaUnbfqY19J2g8+4lLJFjseIikXVZs3WJz1uD6py1uPN3H4/NM3lhuc/QguOaEME26lxvfTDFvtU08rSu1ugh5fWKd+j+gPkryITP9F51gE652sXp2uPr1Xbd8tfX2nwRg3yooqJb7ihnxl5KRvsL0wNE2+x1ucMetKdIpiy5bo9cWFbLGpDHDGTZ2LNGAh/5+CHS3klnWTUdTkIRMnpVGKamoxQxHFYpNzFNGNw5k9NDBHH3I/nR2dPDu+++zdm6Wg6eMZr+7fs99L7zNU299xGkn/5AP3p3J+x/PobYiUlh5lUZMCPNyxsspKXqnrdORtVkjKg1dQ5exxqxL1NRo8OpMrDKYUOJSbcj2nSPjGGxI63zcmlc1tVK/jp23aPRqrMy4rM7qlLbFWbp+GxNG1CsvuYqIj113Gsu6hYuYUuHj/XaDEGk+Xb6Y/lWVfLp2ObuOnkA2kSTg92PbktGbrGkLker1cMhEi5fn5RUhVSHUinao0mYsLTF4aZHFuRtsrjsizNamXn5zbJR52zTu/SDGulZ5gH1oYmIj/V/9u896v1C9uOwxyeX8k8CN/ZPolO1iRNT1Txdf+9p38+8QvX3P0K3AOdIu/eoXqL5fyqV2WJ6N8Sz5JARDBnW2SzztsmLWYj6as5hAZRnDBw1izIA6hlaGGFRVQkVFCrOzna5NzUTKo5TUDcJXIh6RNk4midPVTtA0OHb6/mRiSeKdPWh6jvNOOoQD9tqNh59/lfPO+xHfGz+cu+57FNMfUBNxMishZC3TsJUjkIha/T6bWksn67q05RzaFJNIfMxcPky4TCjzsk+FyX4lHqLeDGN8WWr9Jm9uspjZBRV+g9Eeh5asS4/UCzWXOSs2MWpwP8WUFiXMqIYKtNggMh0tDItolIVL2dLdRq6qmkQ8TltPFxXCcRETRRFBGA6tiQBLN8GUEQ41JVm2JYLK5kqy4YL1hIzCWvSic/vrOW4+yctZ0yAXzjN+IDz9Aw/hKj+b2yzene3hnidsVm1wKCn57oNQeeLY8IsfWwKUxs78y9Xvj19XevlPA9AsDivdU9yKv7QKqjeVg+pGuOxSncuvdIjnbLQyP+P3msLJe+7CpEkTaBwyiEggUEjJ8jnVTBcZuKJ/ZLNY6bTaMiyxRAj40MXV0hPAyeeIC7FeyAJiDuiaxDviDK8o45dnnsiC5Su45vKfMnH8aH51/S1sa22nJlqCKa0vqS9qYkPgKg/ikGkzUvOwOG/RKTBLyYJt2GrbbN2a5o2tOpNLdI6sC7JnpUvAybBflUvY5+XxLRbVHhjlN5mbtmmxdVZu7aVp01ZGDKolnRZjGZshw+vp9mc4MNPJK00JThod5YE1a4iW1TB3yWfss9MuBfyHeNvpkNFMlm31MHVyjpG1Lk1L85R7CjYMct4yxQPAEW6glycW59ljSJxTj4jwzMogmz4Tk8Y8jYO87LFHjp9fkOesU3z8+MIsz76eJ1oq4MnvJglRrJte+NHBDoce4GL/69VPSnh/L772Lx+DbwIp7/sGfwLOKNp6fSkjVsPHcYf9D4Dd3wwTrDuIk844ijGDB2PoecXYc3WPEgoIItcW8z+RWMv4oOHB9AfxhEtV0VkGiMTPQ6lbNFOx72SKzc2m1N9T+F6vl1Q2odQqe44dSbxlI0ftOYUpY+7iN3+8g3ffep/6cjF2kczXQhCVou/LSsZrWwyTbVkQuI7DUcMCVEdcPmzKs7ZXY0HMZUEsy4iIxikD/EwL20yM5si4Hv6+2aLCp9PflAB0WJPR+GTpRgb1r1TbnqKqemTOtj8HeH3MaFqL4fNwWH+Xh5o7yaYSzF+1kuF1daqYb4oLlGGyqUNs4hPsMkbj1aUFh0rFoVBuSIIr9tAZz7HrIBg6tIYbnrdY2CzMQtE8+nHeyvDgYxaRmgxnnxPgmfsDnHK+wyPPScG60GX6by7lcm+Jg2iOq84UoOa/8lhX19XfZPX7pgHYdxYUeNEfgJt25Kik8lDH5dabytBDJ4M/CD0t5JNxhbfIyzCNL6BmHiQbFSstR7Czom+TYqB6Uvu6IOJ3W9C/idBRVfvUimFgy+opFe3im0hlZY7CQ6Knh35BHw/ffDV3PvoCd/7lTsp9EBajPvGec6HCoxG3XWp9BuF8joSjMaDc5vBhLvvUuqzYajFjAyzqhVVx+NUyi30qffygNsToQJZDyjVe7MypQ74nbbExrzGvOcbYtVvV8FAqnVUrKmaQqroGDp2c49Ulrfz5sBE8t3YFvSKY7d3KWkOjsaKGklCw4LQUC5LPdTBhuI7fK769hTOsql66NnlHx6/nuODgGj5dotHTG2Z8nXQ+eqke6DBkqI9AjQ/Nr3H/gylmfmLw0J0RMvkEz7xiEYn8s27zPy27xOIWf7pcY9go++uKzn2r3wdFMYv+74Lvmwbg9qugnAXP+irESC5V+ROHH+8m5s+8iJsfqaY0nKXK1BheE2HoiCHUNAwhUFqBP1KKPxTB0IK4ngK5XQrMYq2g3M0VPEf/3Gy64AJeNBn0iFWrGq1TASpBKZfuleC0SXZ1ct6pxzBs+DCuvvpaYp1thMJ+AjmXWo9Nm6oZOjT4TFZYDt2uxpQjoDvmo3/8KHbOVvDaq0/z9zlbFZnh3Y4s83tsflzvZf8qcaXM80q3FLI9xOw86/Ian67czOih9Up8oNQ9mkbacThiyhAWro3RHMvy893queDtJg6uL2N+Vwfd/rBy5JRErTcXpr1Xp7FBpzas0xWDQNBQlhWidO7qTXHgAB8dbRFaO9I0lJlqvHTooHIWxHp49JVORbvafxedP19Xyv0PJ7jh2jh3XF/GJ/M6ae+WVfTbFaTV1ht3OGiaw09P1HB7C55yX3NJEP7i85D4Jt//G76P7UUKlxWlNf+0Cqo50JzGmDHrsJ2N5LqGM2xiNXUVZZhWns7VKxVIKGelsHWDcHl/Iv1qidbVUVpeiymtC9nPixIs0TxLwVGCUhcFgqyKykFTrAsE8mgVglaJClxcWWFwiW/bwoE7j2bgw3dz6WVX0bRoKZ4SjwJgNgYNunMOgyUAkxaLOl30sTp10RD1Fb9G845kyKFn8cqhB9G5sUXxoiWjv6PJJt4Q4MTBOtn1KR7rKDCEN1oaK9tSLF+7icljh5JOZdXZTmT+AsE8ea9hLNqwlRN3H8w/PmunM5Hj9CGl3LqmhYpwkEgwQiKVp6MH6hpsBtWYdMXFYLAwXiAUr0pPjvFVUbZ22QRCorQRAFCQF9Z289TCLX2fPve9qLFgaYp3/1HDtb/qYdvKBOf+MMyVN8XUCOh/eh5Uc9x5cbS3uOMyWdDyRTuJr139pGQ355tsvX3Xf2JUY23XWpEOyVE7SkikhCVyqyduKad57lTSKY1MPqPczTXTR6T/AMK1m+iVbQAAEABJREFUtQQq++GPlCnDQRmZcTEVjle2yr7NuO+f1PcuymyV7kLacLJQikuSEi0UFuiC27ymgD2xjm2MKIny0D23c8VvrmH2m+/jqzAZ5oWAbtNhWQz06Cxutli+poSd9u0mGbuKUPnPyLitdCQUQ1th4lTf09V5eFOajrzJD+oDLEunmZUsdHHW5HTmrthE48BaRdwSnIcIU0WXN6x/hGwupbzjfr73SK58ej4X7dafQVt6WLJpM3sPG0F33qUtIY4BeRrrTOavllaymGjnqTd7GVwWoCRYQjydVcMMtZVBXm/q5amFzWoUQPoqIkDVPSbz1+k8+nwvZ53gp3dVgiP3rOLGewudH7Wp/AcxKJ9lKu3w4K9dhoywv67m17cQbdtu9fvGG/5/6pTU9/Z/Duy3ncvmdm/axZGpeE8bJQ3v0j5vN1yfSXToUKoGDCVUVqEcvqXeJYmG6ZEUoSAxV4M8MtNRII5//gMLGBpp8RWIAJpA05WyWZwgiwDJ4iFHBpjkf4bPrxTJYW+OO267gZtuvptH732IyiqTQT5DdUamRA2a23M8/6bLTkeEMaynwX6NDYsD9HbFFH1UlhvJQg+tl63S5NXWPNsyLvvUhWleJ0BKjea8zcbuNPOXrmfvaWNws3k1qC3BIfrCwQ3VJDNZ9hhYRmNdKZ+2dHDm5ErOfGUTyXqh9PvF2UEyJIYNNMjmU9haBN1Nslu9IEJE5q/jNTzKa3l90uGhT5vV2ILYmclqK5ehHkSNGXMc9hoVJNGbwO2WGclijPwH0VfIeh1OP8LhtBMd7B2f+9iuQ/aLImv8G69+6ud843f0xQ+Tv7MZuAK4s5glf2WAycW1dMr6NzPInIin7FxCEeEaCJkzh5uRWQVB0BoqQchadgGELVutKYVYCbQdPGryGUqfWYLQLRxqxGdDorBIP1YJiiavSUB6TEUj1TpaufKKi4jU1vK3a/5AQz+dhpBBMOuwzmfw138kOePcWoaMi4OdpP+QAF7Tp1pigpOT1esHRwWZWmJz1r0OszsskprGAf3DPNcSV3Dw5ozJ6jUt1A+oZEx9LZm0FL0L78rQPThC/9dyHDW5Px8vaeKYneoZV7GNldtaGVZXj23LjEyOqrKCR0oinWNyqc5AgVXaeQIegSd51QD9fR+sUCMFsm/Irvr5XlFQC9OxzcbyBGmKR+hdZNEdcymLFhpO3+SSI0QiDROG57nvCkPBNHYw59EXD0ZxhOOhb5p4bH99G684q/iD7gK+Dxy4Y7lWYfCnst9rZDz7kdd3wnS7VSHTkiJzRpgtYtLiw4yE1IihuAKJnVShQrfdKt5nTK0+6ILXmRp8VmpqOfuJj6X8PQfd9KlsXNJncTrXbV2VgRLNazn/tBMUgf6hq67gAE+OOq/O/pUat7fkuey3MZ57uoxsqoOxY/McfpDJs69YZHI6jTUO+17ipV+8lxu7vVz0eI5Pu3MELJ09KwK82p5mSdJhUMDgo1kraDyiQs2AKGOX4hi01/CStHLsPKCU9U1h8q6P70+o5vbZnQyvqcMVlawmEjQ5aUlhO87UgWXFuWqLiN9PXXmYp1Z0s7I9ppBxebWg9RlI9412y1Sih568wS/v6+bO35Rz1L46z78rdgv//hyoxLmWnF9dnvwd6P48tli96l+79fYUE9Nvdf23ZoWnFYuOZf+clBQ+EOlK+Nw/kvXcQCoewMn24kih2jAxSqOEIiUKAKm25KI7uNqGXTnZFL5Pccz8i+F2md+VZESCzWNgSLCpXrBR4EF7vYWExMqhy0yGnD/zOZJbWzjmmMOorKrgb5dewFirl0EhkyP7mTz1fA/X/b6K3/wmjJXt5d67I1RWeti4yeaKK/w01HcppXFwzxAnbWhgeiLG72ZuZZzmY0TAw8q0xeIUhPU0785bxRH7TFHIXzWr3DcHbXgIBz3sPaJCERT2GNaPe2e1sKkrialLT7wXf1CcyR2irsbQyjDbehJ4DBl68tPjeHj2M1E2oYIv4DrUFWk/cgCTh1Ee25FDYHxNOwdM9HLvP3q54XdlSrzxwXyHSFjEvTsOwqJ3Dbmcw6NXO4wY5WDF/u3We36R9/wfbb3/bQBu3yE5F3hqR1uxfJmC6DhbMJMXkU78FscbwVNVSiBSgy5KlpylnI0k+3CsHE5eNIJSMf6CZ1y4CvGtsjBTxydDP6k42S1NxFvWK8K9FK69AR9mSRRdEpxIJUSqMUJBvJZgxyC5rZW995pK+X1/444LLiTasZHxES8tJR6uuqqD/jVVnH62Rnl9gnv+FikwSbQMaaHcd/lYuXEix/zp9/DuH3GyM/j93F76B0xFuFqRzDMy6mf56o30H1DF94b1JxbPfD48X/hVNIZI5ySVoDroYUhViJZYUpkzinCxUgrHpFVWHvF56PGZilsd8pk8u7qVVe2yHxoMdG0OLDMYWO5RvsXPbLFYlJD9wWHykBLWL8/x2PVB3pprs2JumntuLGe/Ezvp7BYy646Pg7LKSbfjb7+xOOFYF6vja4Ov714/Uux4fK3Y4H+5AvbBLKXhfHvxSdhhEMpLpqeDUPRJnJI/4Y/6RU6LbVnodp5MTyfpVE9hrrakHDNSWqCIFhfUvqVVWcZ7PWS7W1g9+z1WzlvA+rYOWnvSJLKOmvUIhYLUlUcYGA0xoLKMusEDKW0cSaBhBEaoFG8mTWbrVsYPr+Oq++7gzsuuZsvSBRzez0+ZpnPOOe20ddRyxS+iYLQpPraUlnrW+ZjzxhQm7XUD9WMn0VV6DT9OJGnNfsyDi+J4la0TagDriKoAb3+4VJWfakp8ysZLTYsVbSkNjx9/wCXog6EVYZa29mLZfvX3JdBCHosxNRFVABZr1rCIcPHx4mLF9WaY7nJMfYAOzeDRjhzTgi5HDwyzaFmcPUaK8W+InS5u57J9g/zpfGi1M/QbovHz06Jc/vsu5Zb+1a1Y+s9dPS5nH+Vw6jEudqdk8v9y5VsOnLnda/8nW7C9XVY8Bdh1R+dB9WWujtf8CDt+Oas/3JNMqpNcupdk0iJYN4CG0RMoqaxVNyibiBcCULgrXp/CbqgCr2GwbeNqls18m972LnpC1QQaG6js6cTo2MKW9gQfzW9mRSKrVo1hFUF2H1rFUd9bz/gR6wgNH4evYTCm1yDX0ancyH9935954Ia/sPHl5zmxn8noUi83/2oLH8+I8KufDKcqGGH9BlmT9mby4T9jwLAGcvkc0YYx5A+6lPNiPbQn5vPyOguvadCchRUph5F+m8efn8uZx+9OMChecuIdYn5eXBcTRVPX6F8ZoTvXjsfyQdrB47epjkBjWUDpJE0tr3jTH27uYWlrD0NMnUPqg7wRd1jYWbD4c1IaU+oMynA44+h+/OMdOZYZ3PhuTjkfXfUzD8QSHHJAhJvuMUlmCsHVtwr2Bd9ZR9rce7UDaemhf20lWV6WH3x8AdayY6Xz/6sAdLd7A8cU2R/VOypSS1yKiNIwPiIcWM66WaPwV0Vp3OsA+g0bj2u5WGnRj0uwCgrKg2mIbFTumfTjCtL7UEkte51wPt5QsBDmakovSW7LarrXL6ejqZmX5q7mhlcWsKS1hyWtvTy/eAuHjlnF8VOWMWHKGMon7IIRrlaQSrFi/fmfrufVCTsx97ZrmBLKMmVKgFs/jHP4J11cduW5nHnqqVT0L3hPZfJZdUSQ40Ll6Gmkdj2Ta3SX5CPzebelUAGY3ZOlX62XQCbG356dxalH70ow7CWZFJWO9HdVoQjHEp8PUY67VMvcRruD1qArWlXIbypGtV/LqAfwhWVN6maNrw3xbEeWzYk8HoGCi7m3prGxx+CwnSJs7tV47f0eynUPgYjNXTMzNPhKOe0sh1Hjskwc5+GdmVki4QJery/4zjzS5q/XSPAVBMU7wGuw3Q53trDeiyL2goT7/ygA+96UfDZbi8Xp94pv7J8u0fsJ/aduYhe+8k48ZZfi8WvkOreoKX7FVxFIotwkQ85CQpfXVVlFjomi5QuXRFRAZuPdRadMVZHGqGgkRIi8t4Sz6qoZ21DH2fe9yjZNozud4YHZa3h8XhMnTWvinOndTJp+MEa0P6QyWF3bOPTU42gcO4KXrrmK0s3L+MUkH++3tfLA7y/krRmvcc5PzuTwIw4iIBNQcv5QSY9D+ZTpGPFt/OG4bZzySDMrOzWSaHywzeGoWh+xWA/3Pf0Rxx+yC/2qvWRSSfzeMD2JDM3btrG+tUtN4lW6Bm0SwPUyM6NOz2i6TVnYYFXM4pM126gO+nirNUMyb+ET2qt8npaY7Zh0Onkaa0pZt6Cd+8/ys8s4g0g/h0TAZPmCPJ/OMtlpYJJdpoR464O0qqluH3z3/fvg6ztyXQM8Xvzn/yr4vosVcPs35ykCLkU3+Lcdb8Vy2bgZjYr6leSzN5FKno9hmqqsIsVbRTb1+dRT7eTTiABGsmTd51OgcNwCXUvxlSlml9KisxwC0QrMkp3paVnHgZFqfpd2OfOBl1S/+YLdBqti93srWli17gUuaGnlqLPPRqseRK63l3xrE6PHNDLgwXt54tbbWPDS0+xdDtOrfby+5DWuPvE1rh8/maOOP46jDprOmJEjMP1hSvuH0accjqfrE647ZAunPZYl4RhsysP77Q77VvroTcd48MX3OGCn0UweVk0yZzN/6QY8Tpzlm7v5Xl0YN2myIuFh2BSNzoRNS3ua8Q0RQmGTlz/epIBHW1IWI8tcpo6K8OislIIpVWs6w4ImI+pdxlZ20TjcZXCNhc/OQ7cPPFlGT9folqnFhMPUMSJ4EKmXRlePo7bdb7jymcXptqv/lcT+/yoAKT4NZrEg2a+onNlBUlKoEbo5HY/+MSG/VP7Pw42nSGR7sDI5kj0xsmjUNI4gUBEtmElYOdEfKKm67vWjfQ53LQwnuWaBSmV4vFQNm0DPxg38YH+L2Ss38MDHS+iydG45bCI/2dtmYXeat2Z+xqamaznr6l8TqhtIuqebXNc2gl6TM3/7Cz7ZY3dm3XozVa3NHD/My/55gzebFvDELxdw+zVXM2jsePbef392m7Yzo+sb8FTszJ6jV/DH6a388vUkSd1hcRqsTpMDKvx47QwffLiIeUtLickZ0s1h+/xq8OmoqghbYgZtuof6jEVb3GFFayeHpP3M3prj2WVtiic/odbirl+HWNjs45FZCSK6To2msVNVjj0G5dFdg5bNHuasi7A5liOechheaXLYmDye0iy9Iz1MGJWnokKnZavDOUc73PPbb7ztvgOc0PeR/zeJx/8qALfvF/+xqBu89OuDsLBAmvqHaNpaPvt4PFtbMrg+m+qhExgy7nsEImHyiXih8m2YCknW11GSwnXBxFh9t+L3FDiLHCPzRBsGktQyXPmjA1ja3Mqjc9Zy5OSRTGyIcOT+h3DkyWfw1jMv8Y/rf8chZ51M/+ETyWUKTEO7q4dd9t+TkZOm8MZf7uadlx+n2p/jgAY/e9W6NCdyLFo1lyP6EKsAABAASURBVLc+natmFdxAlMrqKA0laSaV+dQKtLgtrVaZ5SlLteP2K/NTXgo9sbj63Xt9Pt7YZOExoH+JQ3tPlpIqjc7OIOlUN21dHcxpCfKXeV0k0wWk3PTD9mXXnwxn3p9eVPffp5tU+yxG1vlY0+3lo606s5rzLOvqLgD7ipXUa3NBrjg0wmuzHTxDA9T107nyh9389BRDjVR+g+ATYtqhxdf+q6Tjfx2AcklkaUXVTDlw+o78R/q+VDoARmALI6Ztw567H7WjDqGsOkIuFifW04luCncviCcQUXu81NRsKS5LguLxqvbTF8UaBcMo9qPT+GsG0d/0cveFNgdecTd/eGMuT513GK2rV9O4x/4c+ZOzaFu9kiWzPsC2NPqPnKRaeULTz3R2E/X6OeG3v2Th3nvywq23sXLFcgZXm1T5TY5o0DnGa7A17bKqK8Zn7T0sbYaZMob6OR1Wskmdtem8gjKNiJiUiym2q7E6btGRsdlnQCktKZdNeZtRJSV88oZNJuMqDeCts7exsDVJeVkJXd0x9jn0aGAB85dIy1VjsB9G1QV5ukXjpdUppUSv9XsYU2awqlPG3AtZ2qOzMlxxsUVdvzIuvC7P7Zdp7DwFXPHC6KOefX3wiX/M9CLB+DsNvv9VAH7REyooqIX/+KN/tRK6eZ1whcXUQz8k3tGfxLbJSm7l8/uUYhq/V6E7FI2hKL2y0jE8RhRNl6pq0TxMqagL44yFDcJGi9Yyab+9ufuKBMde+wD3vLeCC/cbS/vyhUQbx1LVv4F9TzqZlk2bFHItFImqs6KUTOxcBivRzaRp4xg++R5eeuAffPjQIxi9KdyIjzYRxhoaJYaX/lGNfMClNJUnlnNJFmhw6lggJcKE7TC/p+8eykdT8FH7aHOK9zYWyin+BQZ5SwBNOguSDp3JNFV+nZrSIUyd3MsBB79Nx5YlzJwJY4I6/SIm77U5LO5KEdSgxNCUVcV5ewWZOtjmzdVp7nnXYuIw0KqD5HoM7ry8lQkTUSChPozyDq6+e7W2CCbo/Ladjv+LAGS7BET+/HHxjZ/6L4NQ+cumiUQfxOtdS6zrcGw7gBGUpMOjusNyRxVMyJB2koWdTuAJRtQNUzdVYX/l6wurYoGG4JD1l3LMMUdy7ZrNXPX4m4xtqGYfxyJTUUcoWqkMqfsPHkUukyGfz2HKTIZ8L+lBi8tSjxSaTU688Fx2PmA/nrzhzyx9/xPCEcnSPWxJQktaaoVagSdTsM5WpChReGccl6jfICDvVExwhMbqEXKWqQS1ZT6DQeUe6qtt1ibTzFgKLXHUNNxDd9UxZ95yjj3dg+GZwWOPldHWnGXPfmE+bkuTtsTEsVCOybgaq3oz/Py5LPcdGebKg3ROPNxDNuBjw2Y/Ow9qxZB6d1JIEF/bE+67R2KnsG+xuvE/Cb7/ZQB+NQilZxwrFqx3mB0XoOeFZqQv9CEl7nK2bTiMeGc9/rIw/mCkIN0SRXQwosxyRJCaz6bw+AqcQdUJVX3k7Z9rGcPUsI1SfvnzM5i/ZiNn3fcSr115LGOblhCYur/wCnAsF4/Xp8j3fT4ohV6/SMtMFfiZ1lYGDqzh0ntu4vXHnuHVe+8jFEsysNQkF9FIWjJtJ8P4Lr15l3ZLRAiFXyvhwuS6IA3ewryLPxhQfnReJTxVgwg0BDOctJuX686At1akePhNi3sf7+LkMysZOjzPqkVRbrqxmWERH5915+jKC8HVVG6cciMrcWkwhCag8+bSLLsN0Bk8Po02NIed71GtNiddqFX+m+CbBxz0v1z5/l8EINsFm/zGFxRnjIU/3fcJfGUHKL7s6PjCHTSMfoi2pmn0tO1C2pdQECLDG8AXLiVQVoMuJoQyI6KcwEXqJaJMMXIprl7qWxZWRpmv9ZZV88B1l7D3aZdz3oNv8/zlx6GtWUT5uN2VMkfNtEv/uShHVJ66MqkuWkWROoi9bKJXITyOOPlYJu+5B0/fdhcbP5hBvyBUlZj0t2zGKItWTQ0+deUKD8SmnMPczSnsAVG+VxdVD0/OlqGpwl4td725NUTr6zqTJuT58QEefnSYxQsfJHno+jbuvSHK8nWdtLTnyYYNOvN5NZQlD4vMKzeYBmWGS5ftMmVkCYePMyir70EbKEQuG91bsK74GlnV9sEnHOfDi1SM/2nw/b8IwO2TEvnVf1f0ib1ru1R+Bx+JdE2kEOtSM3Q2JZUbaN84nWRnPzzeNHY8RrYrhre0DF+0BNuQOQ9Tmek4Yk0f9BeGm4peIWrbllN0NkfFkGG8dPfv2e2kC7job+9yx+n7YUg9b/hknIx0OQReWXi7sqIWxDly/pSESeRe4jzukunooq66lJ/ffC2z3tyPN267k96NLZSV60qK79Mt+gd0anyaEjLIQFSJZfLp+i7WxSwOGFRJVUB4fnn8hkGZ1yVoCLnLw9ZNfl58zKW+McchUzyc8Jc4y7ZmeGmmy8vvBZm9qOBEGURjZNik2iN+Jzabci75pI6dSOAblKdiT+FJF0NIBr3+9T0yigXmk4qvfWuBwf/fApDtVjyjOF+8pihiKPtXtUJ1rLN0AtFWGkL/oGvrJLq2TMbKlRNw49jkyKR68YXDeCOleLxCrE+jJTN4AiWFuZLtZB8FiXmGxonjefXBW5h20k/57XMB/niMiemLEhw8QvH8RJMoK0tB4l9YCWXbVPVGhQWTldggl81AJsEe0/dg/C5TeeOxJ5j7xDP4e3sIRQsTf17JqkXco8OAtIUe0lnWGeex3ix7Dq1k7/5BIkIycPKYpg+fx1RzzMFAgG0tQd7cECZS5Wf4hBRXHAuXn2EyewU8+6bDa++nmLsupjxAZKxhEvDrHxnsd4qFIW11yW0KUK6vu/oWAPn/b6Vis919+h+wFf7vAlAud7uKuniR7FyUcU38uiD8IkGRc1KeikFzCZevoqtlZxLx8RhGgJDXJp+MYaVzeIMZdCE9ZrO4eUeph2VlVKUb0aiKclrg4bEEk/aYxvP338QhZ1xKZcDPFaIhDHoI9xuKnU6rzkxhCy++D6VPLAxEKZ84JX6VZMWjkhSxPTj+gnPYdfqBvP7Xe1n+9gy8hk04YpBXQgyHgODfLIedS3S6nTxr124h3hll+qhqhlYGyUil3bEwTH+BnOCz8fkN8v9feVcCG9dVRc//f/7M2DO2J46XLM7upEmcOMQqELUppcE0acAgUgooRZS2oiAWibJISKEsglKhSIAKQlBoQEDZEkQVQYgKQkQsKU7TYnDqlOKk2eplJvaMPX/Wv6D7/n32y8hb2iYZO1f6ijT+nny/OfPeXc49d7QWXX+uxfNHR7B4RRabt4aw9YsuvrIniqPdrXjiQApnu7vxhfdrePPtDpBz4aaYVD45+OSap5lQ+kvZVnO1wHe1AVhatnuRQfhDjpQxeYDC/R4FHaFICgvXPgVr+EVc7L8JmeQK0ageCllwrALsIs3NCMAxcjCtIFxNQ6S2TjClBQOJpkwGgsgODeGOndvw68f24j0PfFaMLvikSVEzULmoGXaGOHrkR44HJDLv7ee+lccMmIBdRC4+gMVN83H/V/fgPzt34vBPf44zzxxHTdARjJh5IQ3VAU1ErvWehuWhAM5ZSfzq2Cialy1A+6p6NISLMMjnLOqi/ZR2TsOkucZUPqtC36moGH9RWZ1H48oM2m99CW/9suYPWDOKcEd4ZMbkrZNynQ0mE+9mYkGAgXcFJI3KC4BQaDyUGPsA15C/AaBiut2QggLyDyOx04hUn4Y1tAqp+BakR1eIyeSBijwCNDBGM+FSjlAHkq6N6oYlInEt0m8G9ckGkI0P466OHTjwAx3v/tCnBcI+tT0vdqFw02p46ay41580pkaO5CfyMzEqPZ1UHgKwKSgqFNGyYTnW7f0Snuvswj8OHED8RBdMzxalvohpIEtpE9iorzBgOQa6L/Th8f4kNq9uwG0rY2gImsjZtojuKY8o/GJQv4wJx6MdPQQjlELOehnhl7lfRmp4Y0ZH7j4AH+Vg41WzWmYbAMFAo4XQ2C/8K4DHeVfE5AEKHYPU9OTPq4vU9SIyrxfZ0SVID7fCSm6AkzUQqPSgmzlB0SdOqTV4FlX1C4BwjS+hQT4eSXwk4rizYwcO/iiId973CTjZPB6kBHaxiMjy9bBJ45nulzuhPNIkU5sapNS5I5op5DicgoVsog+b1i/Cpkf24N9/OYK/7/8N4mf7hB4hzX3LF3NIWjYyBVtw2ObZafT8K42+01W4fcMytK6eL47u9EgWubw/7mz+0iSWrhtGY/MgAjWugA99IWUDwxQm13OI02FP8L3GtQLftQYglO3eZDmvLUz32aM4wpPshgwIBmJF7Jy4Yul/whppgZVuQSGzGFpQRziiQytaGOl7CRWNK4QUHPUSk3hRIGAi29+Pju234eBPvoOOez6OwUIOD7/LhZPLILr2RrgZIljRyCs/RSNGgvF3Qyruyx1SpKBdB3q4CtGmKNJ9Z2APnUVr20asuaEZFy6cx9BAP8LBCALVNUgkkogPJzE4MIRk/CIK6SFY8SSOPt2Nzu4omtesxM1ra7Bi7QU0rh1AXVNGKFMJ4KX9TIF0EyYxuYY6Cwp8jLsa/S6uq+jvlSMApanMWorGqNr+KICb+YaZAZHqsJEEYtEjiDlHkBlpQcbaCKewGkV9oQhFM31nEanPIBBrEEln0ZscCiIbH8Tb33Ir/rh/Hzp2PwBrtIBHdhcFO7u29RZoNg0iJF6iTxkTOcKxGIW0bPh5BI/PHxtGgK1qakYxNQgr0Q8tYGLl+hY0t75OaNwYGlUkSETcEL9DE9FzxSDSuSKGzr+AkycOYbR4DK9/RxjVdTnuGAK8DANv8oSyuuMZXM34HPdw4Grk92YbAMn8rmp/wZ4FsJV9FOKf1U99LEsgUqgrUyYuKuedQGXsBJxCBIV8M+x8GxznBmQHDYRzFTDr6kQOEXYeJvlliX60b9mEZw7tR/vuD+PefU/he3dn4aVGULtlm9hNvYIrWDmXZtLH+1fEyAfxr1/zpZKhGatDNGgimxpGvmDDdDV/3rCjwS7oyNKITqKZ6VmEgj2ojPVgUeNxbHjjgP/XWjkxKFK0p2rTAk/KSagazQ9xVUO+VhbgKzcAysWTlC6XE9Y0MOfz3H1nTgdE6SMKc7gx3LRQEewCol1wnSg8ZwmK+VUoJtoQjG2GY9QDWiUNnUR6KIuWVUvR+YdfYPvd92PXt57Ejz+yE5o7itiN7QhWN8LOE6PYz6+Pz5yjfmW/HDg+S5lfcQCjIoZoqFawbgTDm4KVfBx64AxM7QUYxkkY2ilo2qBPKcv4s5bFO/sSOdMJjqvA07ii8RBrtcjPumyAV64AlOYozzfITvNjDMT3KuCbAojyx2OSCn5bu5EGjB4YoR7A+R28TBSGuQ6usQTQNyOsR5FPLcOSmio8/eQBdNz7Gbzt63/Cdz+4DW0XD2HBTTsQaVoDmxQYCGwclQjyBfYeAAAC2ElEQVQWDhMiZFDitwwY0L1hCDlRdxAmLsBDLzStFyHzJDSPyKb8uNxoLgSZNCrPeZfjR0vgPcsVp98qa+iWI/jkw5WzSRUGnXNV72OJOOIa7lLAp0bUE5gyllUAhnMWojyVBorHoNNFsnakSqpFYVsBVEc24Mj3TTz86Ag6E4fR9oaNsHqPIxJ9E4xwtQDVmCgIUcDGdApIs8WCbtNwSNJu7oXmJSBmmfJ9fLNvrAc9fs0oLlBTKuCGsL084QrKepQl8GYLAOVCu8qC0sj3O7kNlHbGuzh/KO+Vi49pwShsvF937C28tMi9edbfxI/2PEgvZ4F8p/+r+WN+9mymdgk5R42lXH6WGQeiTCQci2rBYxC+za4Kyvm4na0ARAm45CdINPF7OG1zH1dTlk4Q1EwzKaMUkEpoIVg2Hpxhn5RAFHtfpUt7hY9+WWCbCHSaUj47qORPS4FX1rvebAWgNKcEiKfYN/wa9y1QZaVdaJ5dNhilSUD6TOtxeYqJwHpFzFV6riXo5DH7M66hn+PX5M+d2QS82QzAUiBKPyjDDBu6VrJy1y5ObpdOhpcUMfXsvZbmKs38ql8HlsD4Pesuk/shTYJyVgJvLgCw1EeUO4HLu+I3+WpmCbk7GIx1EyS1VQBcSVCqkQYUv1YFHH2RnuM0ymFmJ6vndqAcKhivlc0FAJbmEKHsIg431vyPc4rEP2wDcAuDsRXAwimOZrlbqjYdOEvPaDU6nwjcKQD/BdDJCvOUt/M12C79nLzZvtvNdQBOtCuqYKQPcJi5iHSBJYZXA9jIYFzPk0EJlDUl/terNaIx93Md9nm+ugD0wJ+2rJr8f+UXYE6B7noA4GRglMedbAcY5cQtXdJ0Lv0RQaWJVR4a+Oiex6CtFAm+cd/SZWpZlt8zxa0HcQbXeQZfgu/BFIDz5jrorjcAqlaaB5FHolpZcRk0A0zYfK1NfgE0BWyq+3Bd2f8BfO27Ed7xnFQAAAAASUVORK5CYII=)}
  html.moldura #lr-barra>.lr-g>i{display:none}
  html.moldura #lr-barra>.lr-g::after{content:"COYOTE";position:absolute;left:86px;top:10px;font:800 16px/24px "Segoe UI",sans-serif;letter-spacing:3px;color:#ffc800}
  html.cy-faixa #lr-conteudo{left:52px}
  #lrp .rb.atu{margin-bottom:4px}
  #lrp.dock .leg{grid-column:2/-2}
  #lrp.dock .rb.atu{grid-column:-2/-1;grid-row:1;width:28px;height:28px;margin:0}
  #lrp .rb.atu.novo{background:var(--ouro1);color:#141005;animation:lrpulso 1.6s infinite}
  #lrp .rb.atu.indo svg{animation:cygira 1s linear infinite}
  @keyframes cygira{to{transform:rotate(360deg)}}
  #lrp .salvas{pointer-events:auto;position:fixed;width:290px;max-height:calc(100vh - 70px);display:flex;flex-direction:column;background:#12100a;border:1px solid rgba(255,200,0,.35);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.65);padding:8px;z-index:5}
  #lrp .salvas .tt{padding:6px 8px 8px;font-size:12px;font-weight:700;color:var(--ouro1)}
  #lrp .salvas .ls{overflow:auto;display:flex;flex-direction:column;gap:2px}
  #lrp .salvas button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:transparent;color:var(--tx);font:inherit;text-align:left;padding:7px 8px;border-radius:10px;cursor:pointer}
  #lrp .salvas button:hover,#lrp .salvas button:focus-visible{background:rgba(255,200,0,.13);outline:0}
  #lrp .salvas .av{flex:none;width:32px;height:32px}
  #lrp .salvas .nm{flex:1;min-width:0}
  #lrp .salvas .nm b,#lrp .salvas .nm small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #lrp .salvas .nm small{color:var(--mut);font-size:11.5px}
  #lrp .salvas .ab{flex:none;font-size:11px;font-weight:700;color:var(--ok)}
  #lrp .salvas .outra{margin-top:6px;border-top:1px solid var(--ln);border-radius:0 0 10px 10px;padding-top:11px;color:var(--ouro1);font-weight:600}
  #lrp .salvas .outra i{font-style:normal;width:32px;text-align:center;font-size:20px;line-height:1}
  html.cy-faixa.lr-lado #lr-conteudo{left:296px}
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
    font-weight:800;font-size:13px;letter-spacing:.5px;color:#fff;margin-bottom:6px;box-shadow:0 4px 14px rgba(255,196,0,.4);cursor:pointer}
  #lrp .rb{position:relative;width:38px;height:38px;border-radius:10px;border:0;background:transparent;color:#e6be3c;display:grid;place-items:center;cursor:pointer;transition:.15s}
  #lrp .rb:hover{background:var(--bg2);color:#fff}
  #lrp .rb.sel{background:linear-gradient(135deg,var(--ouro1),var(--ouro2));color:#141005}
  #lrp .rb.run::after{content:"";position:absolute;top:6px;right:6px;width:7px;height:7px;border-radius:50%;background:var(--ok);box-shadow:0 0 8px var(--ok);animation:lrpulso 1.4s infinite}
  #lrp .rb .tip{position:absolute;left:46px;z-index:3;white-space:nowrap;background:#111;border:1px solid var(--ln);padding:4px 8px;border-radius:6px;font-size:12px;opacity:0;pointer-events:none;transition:.12s;color:#eee}
  #lrp .rb:hover .tip{opacity:1}
  #lrp .rb.on{color:var(--ouro1);background:rgba(246,199,94,.12)}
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
  #lrp .toast{position:fixed;right:18px;bottom:18px;background:#16120c;border:1px solid rgba(246,199,94,.4);color:var(--tx);padding:10px 14px;border-radius:12px;
    box-shadow:0 10px 30px rgba(0,0,0,.5);font-size:13px;pointer-events:none;opacity:0;transform:translateY(8px);transition:.2s}
  #lrp .toast.on{opacity:1;transform:none}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const infoAtu0 = () => { try { const a = APP && APP.atualizacao && APP.atualizacao(); return a && a.repo ? a : null; } catch (_) { return null; } };
  const el = document.createElement('div'); el.id = 'lrp'; el.className = 'fechado';
  el.innerHTML = `
    <div class="gav"><div class="topo"><div style="flex:1"><h2 class="tit"></h2><small class="sub"></small></div><button class="x" title="Fechar (F2)">${svg('close', 16)}</button></div><div class="corpo"></div></div>
    <div class="rail">
      <div class="leg">Coyote Launcher</div>
      <div class="logo" title="Coyote Launcher"><img src="data:image/png;base64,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" alt="LR" style="width:38px;height:38px;display:block"></div>
      ${infoAtu0() ? `<button class="rb atu" data-acao="atualizar">${svg('atualizar', 18)}<span class="tip">Atualizar o launcher</span></button>` : ''}
      ${SECOES.map(([k, n]) => `<button class="rb" data-s="${k}">${svg(k, 22)}<span class="tip">${n}</span></button>`).join('')}
      <div class="esp"></div>
      <button class="rb" data-acao="dividir">${svg('dividir', 22)}<span class="tip">Todas as contas em janelinhas (F3)</span></button>
      <button class="rb" data-acao="castelo">${svg('castelo', 22)}<span class="tip">Todas ao castelo</span></button>
      <button class="rb" data-acao="parar" style="color:#ff8a8f">${svg('stop', 22)}<span class="tip">Parar tudo</span></button>
    </div>
    <div class="toast"></div>`;
  document.body.appendChild(el);
  setTimeout(() => dispatchEvent(new Event('resize')), 300);   // a moldura recalcula o tamanho das abas
  let secao = 'piloto';
  const $ = s => el.querySelector(s);
  const corpo = $('.corpo');

  function toast(msg) { const t = $('.toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 3500); }
  function abrir(s) { secao = s; el.classList.remove('fechado'); renderizar(); if (s === 'minas') atualizarMinas(); if (s === 'visual') listarImagens(); }
  function alternar() { el.classList.toggle('fechado'); if (!el.classList.contains('fechado')) renderizar(); }

  el.querySelector('.rail').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.acao === 'parar') { parar(); toast('Tudo parado.'); return; }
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
  function encaixar() {
    const lado = document.getElementById('lr-lado'), aberto = !!lado && !lado.hidden && lado.offsetWidth > 0, fixo = document.documentElement.classList.contains('lr-lado');
    const idi = aberto && lado.querySelector('[data-n="idioma"]'), site = aberto && lado.querySelector('[data-n="site"]');
    let m = null;
    if (idi && site) {
      const topo = Math.round(idi.getBoundingClientRect().bottom) + 8, alt = Math.round(site.getBoundingClientRect().top) - 12 - topo, n = trilho.querySelectorAll('.rb:not(.atu)').length;
      for (const cols of [5, 6, 7, 8]) { const linhas = Math.ceil(n / cols) + 1, lin = Math.min(40, Math.floor(alt / linhas), Math.floor(223 / cols)); if (lin >= 27 && (!m || lin > m.lin)) m = { cols, lin, topo, alt }; }
    }
    const larg = lado ? lado.offsetWidth : 0, chave = JSON.stringify([m, aberto, fixo, larg]); if (chave === encaixe) return; encaixe = chave;
    el.classList.toggle('dock', !!m); el.classList.toggle('some', !m && aberto && !fixo); document.documentElement.classList.toggle('cy-faixa', !m && !(aberto && !fixo));
    const x = !m && aberto && fixo ? larg : 0;
    trilho.style.cssText = m ? `left:0;top:${m.topo}px;bottom:auto;width:${larg - 1}px;height:${m.alt}px;--cols:${m.cols};--lin:${m.lin}px` : `left:${x}px`;
    el.style.setProperty('--gl', (m ? larg : x + 52) + 'px');
    setTimeout(() => dispatchEvent(new Event('resize')), 60);
  }
  encaixar(); setInterval(encaixar, 400); addEventListener('resize', encaixar);
  { const lado = document.getElementById('lr-lado'); if (lado) { new MutationObserver(encaixar).observe(lado, { attributes: true, childList: true }); lado.addEventListener('scroll', encaixar); } }
  // brilhos e contornos vermelhos que a página escreve direto no elemento
  const amarelar = () => { for (const e of document.querySelectorAll('#lr-conteudo [style*="255,0,0,"], #lr-conteudo [style*="255, 0, 0,"]')) e.setAttribute('style', e.getAttribute('style').replace(/255, ?0, ?0,/g, '255,200,0,')); };
  { const alvo = document.getElementById('lr-conteudo'); if (alvo) { amarelar(); new MutationObserver(amarelar).observe(alvo, { childList: true, subtree: true }); } }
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
  trilho.addEventListener('mouseover', e => { const b = e.target.closest('.rb'), t = b && b.querySelector('.tip'); legenda.textContent = t ? t.textContent : 'Coyote Launcher'; });
  trilho.addEventListener('mouseleave', () => { legenda.textContent = 'Coyote Launcher'; });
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
  html.lrgrade .lrg-item.lrg-principal{outline:2px solid rgba(246,199,94,.55);outline-offset:-2px}
  .lrg-rot{position:absolute;z-index:5;left:50%;top:2px;transform:translateX(-50%);display:flex;gap:6px;align-items:center;background:rgba(10,10,14,.78);border:1px solid rgba(246,199,94,.35);
    color:#f3e6c4;font:600 11px/1 system-ui,sans-serif;padding:4px 8px;border-radius:999px;cursor:pointer;user-select:none;white-space:nowrap}
  .lrg-rot:hover{background:rgba(40,30,12,.92)} .lrg-rot b{color:#f6c75e;font-weight:700} .lrg-rot i{font-style:normal;opacity:.75}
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
    const fmt = p => ({ arredores: p.v + ' explorações', campanha: p.v + ' rodadas', planos: p.v + ' plano(s)', multi: p.v + ' mapa(s)', diarias: '' }[p.modo] ?? (p.v + 'V · ' + p.d + 'D'));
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
    const ex = excluidas(modo); const marcadas = l.filter(x => !ex.has(x.id)).length;
    return `<div class="rot" style="margin-top:10px">Rodar em (${marcadas}/${l.length})</div><div class="chips">${caixaTodas(modo)}${l.map(x => `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;${ex.has(x.id) ? 'opacity:.5' : 'box-shadow:inset 0 0 0 1px rgba(246,199,94,.5)'}"><input type="checkbox" data-conta="${x.id}" data-modo="${modo}" ${ex.has(x.id) ? '' : 'checked'} style="accent-color:#f6c75e">${esc(x.nome)}${(() => { const r = porConta.get(x.id); return r && r.modo !== modo ? ` <small style="color:var(--ouro1)">· em ${esc(((AUTOMACOES[r.modo] || {}).titulo || r.modo).split(' (')[0])}</small>` : ''; })()}</label>`).join('')}</div>${l.some(x => !ex.has(x.id) && porConta.has(x.id) && porConta.get(x.id).modo !== modo) ? '<p style="margin:4px 0 0"><small style="color:var(--mut)">Contas marcadas que já estão em outra automação passam para esta. As desmarcadas continuam no que estão fazendo.</small></p>' : ''}`;
  }
  const caixaTodas = modo => { const l = contasAbertas(), ex = excluidas(modo); return `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;font-weight:700"><input type="checkbox" data-todas="${modo}" ${l.every(x => !ex.has(x.id)) ? 'checked' : ''}> Todas</label>`; };
  const caixaConta = (modo, x) => `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;${excluidas(modo).has(x.id) ? 'opacity:.5' : 'box-shadow:inset 0 0 0 1px rgba(246,199,94,.5)'}"><input type="checkbox" data-conta="${x.id}" data-modo="${modo}" ${excluidas(modo).has(x.id) ? '' : 'checked'}> ${esc(x.nome)}</label>`;
  function renderPiloto() {
    const l = contasAbertas(), on = cfg.pilotoLigado; l.forEach(x => pilotoConhecer(x.id));
    return `<div class="card"><h3>Piloto automático ${on ? '<span class="chip" style="color:var(--ok)">ligado</span>' : ''}</h3><p>Cada conta faz sozinha as tarefas marcadas, na hora certa. Contas que entrarem depois começam sozinhas.</p><div class="linha">
      ${on ? `<button class="btn stop" data-piloto="0">${svg('stop', 15)} Desligar</button>` : `<button class="btn pri" data-piloto="1">${svg('play', 15)} Ligar piloto</button>`}</div></div>` +
      (l.length ? TAREFAS_PILOTO.map(([t, n]) => `<div class="card"><h3>${n}</h3><div class="chips">${caixaTodas('p_' + t)}${l.map(x => caixaConta('p_' + t, x)).join('')}</div></div>`).join('') : '<div class="vazio">Entre em uma conta para escolher as tarefas. Para abrir outra conta, use o + no topo.</div>') +
      `<p style="color:var(--mut);font-size:12px">Campanha e missões de ciclo podem gastar diamantes vinculados. O Bot de Planos gasta coordenações e exclui planos: por isso começa desmarcado. O Campo de Batalha também começa desmarcado: marque só se quiser que o piloto jogue ele. Eremitério e boss da guilda (Terra dos Sonhos): entra sozinho quando a guilda abre, 1 vez por dia. Coleta no Eremitério primeiro, sai e vai ao boss. O Altar Divino é opcional e começa desmarcado. Arena 11–13h e 19–21h · Coliseu 9–11h e 21–23h.</p>` + blocoContas('piloto');
  }
  function renderAutomacao(k) {
    const a = AUTOMACOES[k]; const rodando = rodandoModo(a.modo);
    return `<div class="card"><h3>${a.titulo}</h3><p>${a.desc}</p>${rodando ? '' : blocoEscolhaContas(a.modo)}<div class="linha">
      ${rodando ? `<button class="btn stop" data-parar="${a.modo}">${svg('stop', 15)} Parar</button>` : `<button class="btn pri" data-iniciar="${a.modo}">${svg('play', 15)} Iniciar nas contas marcadas</button>`}
      </div></div>${[...estado.placar.values()].some(p => p.modo === a.modo) ? (a.modo === 'diarias' && estado.resumo && Object.keys(estado.resumo).length ? blocoResumoDiarias() : blocoContas(a.modo)) : ''}${estado.msg ? `<p style="color:#e0a060">${esc(estado.msg)}</p>` : ''}`;
  }
  // valor mostrado no painel: o da conta em edição (se tiver próprio) ou o padrão
  const vc = k => editConta != null && POR_CONTA.has(k) ? cc(editConta, k) : cfg[k];
  const proprio = k => editConta != null && cfg.porConta[editConta] && Object.prototype.hasOwnProperty.call(cfg.porConta[editConta], k);
  const marca = k => proprio(k) ? ' <small style="color:#f6c75e">● desta conta</small>' : '';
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
    return `<div class="card" style="border-color:rgba(246,199,94,.35)"><div class="campo"><div>Configurar para<br><small style="color:var(--mut)">${editConta == null ? 'vale para todas as contas que não tiverem configuração própria' : 'só esta conta — o que não mudar aqui segue o padrão'}</small></div><select data-editconta>${opts}</select></div>${n ? `<div class="linha"><button class="btn sec" data-resetconta="${editConta}">Voltar esta conta ao padrão (${n} ajuste${n > 1 ? 's' : ''})</button></div>` : ''}</div>`;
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
  function renderConfig() {
    const opcoesCamp = (window.__lrCampanhas || []).map(t => `<option value="${t.CampaignId}" ${+vc('campanha') === +t.CampaignId ? 'selected' : ''}>Nv ${t.MinLevel}-${t.MaxLevel} · ${esc(t.CampaignName)}</option>`).join('') || `<option>${vc('campanha')}</option>`;
    return barraConta() + `<div class="card"><h3>Jogo</h3>
      <div class="campo"><div>FPS do jogo${marca('fps')}<br><small style="color:var(--mut)">máximo 120. Quanto maior, mais rápido o jogo anda e mais pesa no computador</small></div><select data-c="fps">${FPS_EXTRAS.map(n => `<option ${fpsDe(editConta) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${sw('autoLuta', 'Ligar o Auto nas lutas', 'clica no botão Auto sempre que uma luta começa com ele desligado')}${sw('reconectar', 'Reconexão automática', 'se a conexão cair, recarrega a aba e retoma a automação')}${sw('pvpAuto', 'Coliseu e Arena automáticos', 'entra sozinho quando o horário abre, mesmo com o piloto desligado')}${sw('pvpUmaPorVez', 'Coliseu: uma conta procura por vez', 'com várias contas no Coliseu, cada uma só procura depois que a anterior entrou em combate — assim elas não se enfrentam (o servidor não conta essas lutas)')}${sw('dividirPvp', 'Dividir a tela na Arena/Coliseu', 'ao iniciar, mostra todas as contas ao mesmo tempo (F3 alterna)')}${sw('memoriaEquipe', 'Economizar memória na luta em equipe', 'com 3 ou mais contas abertas, usa os desenhos leves do jogo para o vídeo não cair')}${sw('aberturaPvp', 'Abertura na Arena, Coliseu e campo de batalha', 'usa as teclas abaixo, uma por vez, antes de ligar o Auto')}<div class="campo"><div>Sequência de abertura${marca('aberturaTeclas')}<br><small style="color:var(--mut)">teclas do atalho, separadas por vírgula (1-5, Q, E, R, F, Z, X)</small></div><input data-c="aberturaTeclas" value="${esc(vc('aberturaTeclas'))}" style="width:90px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>${sw('lutaRapida', 'Lutas aceleradas', 'experimental — tira a trava de 60 nas lutas')}</div>
      <div class="card"><h3>Campanha</h3><div class="campo"><div>Campanha da varredura${marca('campanha')}</div><select data-c="campanha">${opcoesCamp}</select></div></div>
      <div class="card"><h3>Guilda (Diárias)</h3><div class="campo"><div>Contribuição diária de ouro${marca('contribuicaoOuro')}<br><small style="color:var(--mut)">0 = não contribui. Ex.: 50000000 = 50 milhões</small></div><input data-c="contribuicaoOuro" inputmode="numeric" value="${esc(vc('contribuicaoOuro') || 0)}" style="width:110px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div></div>
      <div class="card"><h3>Planos</h3>${sw('protetor', 'Atacar as torres dos pisos', 'derrotar o Protetor de cada piso para dominar')}</div>
      <div class="card"><h3>Atalhos</h3><p>F2 abre e fecha este painel. F3 liga a tela dividida (todas as contas ao mesmo tempo). O botão vermelho do trilho para tudo.</p></div>
      ${blocoAtualizacao()}
      ${APP ? `<p style="color:var(--mut);font-size:11px;text-align:center">Coyote Launcher · licença MIT · versão ${esc(APP.versao || '')}${infoAtu() && infoAtu().painel !== infoAtu().app ? ' · painel v' + esc(infoAtu().painel) : ''}</p>` : ''}`;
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
    if (novo && !window.__cyAvisou) { window.__cyAvisou = true; toast('Saiu a versão ' + novo.versao + ' do Coyote Launcher. Clique no botão de atualizar.'); }
  }
  setTimeout(marcarAtu, 5000); setInterval(marcarAtu, 60000);
  try { const v = localStorage.getItem('coyote_atualizou'); if (v) { localStorage.removeItem('coyote_atualizou'); setTimeout(() => toast('Coyote Launcher atualizado para a versão ' + v + ' ✔'), 1500); } } catch (_) {}
  function blocoAtualizacao() {
    const a = infoAtu(); if (!a || !a.repo) return ''; const novo = a.disponivel || a.launcherNovo;
    return `<div class="card"><h3>Atualização</h3><p>Versão em uso: <b>${esc(a.painel)}</b>${novo ? ` · nova: <b>${esc(novo.versao)}</b>${novo.novidades ? '<br>' + esc(novo.novidades) : ''}` : ''}</p>
      <button class="btn pri" data-atualizar style="margin-top:10px">${svg('atualizar', 15)} Atualizar agora</button>
      <div class="campo"><div>Atualizar sozinho<br><small style="color:var(--mut)">baixa a versão nova sem perguntar; vale na próxima vez que abrir</small></div><label class="sw"><input type="checkbox" data-atu ${a.ligada ? 'checked' : ''}><span></span></label></div></div>`;
  }
  el.addEventListener('click', e => { if (e.target.closest('[data-atualizar]')) atualizarLauncher(); });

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
    if (!APP) return blocoCastelo + blocoNumeros + blocoBatalha;
    return blocoCastelo + blocoNumeros + blocoBatalha + `<div class="card"><h3>Trocar qualquer imagem</h3><p>Clique numa imagem que o jogo acabou de carregar e escolha uma sua para colocar no lugar. Use o mesmo tamanho da original (aparece embaixo) — folhas de sprites com tamanho diferente ficam desalinhadas.</p>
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

  // ---------- Relatório de ganhos (Coyote) ----------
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
  function blocoDiarias() {
    const v = String(vc('multiMapa') || 'auto');
    const op = (val, t) => `<option value="${val}" ${v === String(val) ? 'selected' : ''}>${esc(t)}</option>`;
    return barraConta() + `<div class="card"><h3>Multiplayer (Portal dos Heróis)</h3>
      <div class="campo"><div>Mapa${marca('multiMapa')}<br><small style="color:var(--mut)">a missão diária pede passar 1 vez; o automático pega o mais fácil liberado no seu nível</small></div><select data-c="multiMapa">${op('auto', 'Automático (mais fácil)')}${MAPAS_MULTI.map(([id, n, nv]) => op(id, n + ' · nv ' + nv + '+')).join('')}</select></div>
      <p style="margin:6px 0 0"><small>Entra sozinho, anda até cada monstro na ordem do jogo, luta no Auto, passa os portais, derrota o chefão final, pega o baú e volta ao castelo.</small></p></div>`;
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
    $('.tit').textContent = nomes[secao] || '';
    $('.sub').textContent = modosRodando().length ? 'Rodando: ' + modosRodando().map(m => m === 'piloto' ? 'Piloto automático' : (AUTOMACOES[m] || {}).titulo || m).join(' · ') : 'Nenhuma automação rodando';
    el.querySelectorAll('.rb[data-s]').forEach(b => { b.classList.toggle('sel', b.dataset.s === secao && !el.classList.contains('fechado')); b.classList.toggle('run', b.dataset.s === 'piloto' ? !!cfg.pilotoLigado : !!(AUTOMACOES[b.dataset.s] && rodandoModo(AUTOMACOES[b.dataset.s].modo))); });
    if (el.classList.contains('fechado') || soTopo) return;
    corpo.innerHTML = secao === 'piloto' ? renderPiloto() : secao === 'ganhos' ? renderGanhos() : AUTOMACOES[secao] ? renderAutomacao(secao) + (secao === 'pvp' ? blocoHistorico() : secao === 'chefao' ? blocoChefe() : secao === 'fazenda' ? blocoFazenda() : secao === 'planos' ? blocoPlanos() : secao === 'natal' ? blocoNatal() : secao === 'diarias' ? blocoDiarias() : secao === 'multi' ? blocoMulti() : secao === 'arredores' ? blocoArredores() : '') : secao === 'contas' ? renderContas() : secao === 'minas' ? renderMinas() : secao === 'visual' ? renderVisual() : renderConfig();
    if (secao === 'visual') preencherMinis();
    // dimensões reais das imagens (para o editor de visual)
    corpo.querySelectorAll('.img img').forEach(im => im.onload = () => { const s = im.parentElement.querySelector('small'); if (s && !s.dataset.ok) { s.dataset.ok = 1; s.textContent = im.naturalWidth + '×' + im.naturalHeight + ' · ' + s.textContent; } });
  }
  function desenhar() { renderizar(secao === 'config' || secao === 'visual'); }
  function desenharMinas() { if (secao === 'minas' && !el.classList.contains('fechado')) renderizar(); }
  setInterval(desenharMinas, 1000);
  setInterval(() => { if (secao === 'minas') atualizarMinas(); }, 120000);

  corpo.addEventListener('click', async e => {
    const b = e.target.closest('[data-piloto],[data-ganhos],[data-iniciar],[data-parar],[data-minas],[data-coletar],[data-limparhist],[data-listar],[data-recarregar],[data-remover],[data-trocar],[data-pasta],[data-fcastelo],[data-fbatalha],[data-resetconta]'); if (!b) return;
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
    if (e.target.dataset && 'atu' in e.target.dataset) { APP && APP.autoAtualizar && APP.autoAtualizar(e.target.checked); toast(e.target.checked ? 'Atualização automática ligada.' : 'Atualização automática desligada.'); return; }
    if (e.target.dataset && 'editconta' in e.target.dataset) { editConta = e.target.value === '' ? null : +e.target.value; renderizar(); return; }
    const k = e.target.dataset.c; if (!k) return;
    const v = e.target.value; const val = e.target.type === 'checkbox' ? e.target.checked : e.target.tagName === 'INPUT' ? v : (v !== '' && !isNaN(+v) ? +v : v);
    if (editConta != null && POR_CONTA.has(k)) {
      const p = cfg.porConta[editConta] = cfg.porConta[editConta] || {}; p[k] = val;
      salvarCfg(); toast('Salvo só para esta conta.'); renderizar(); return;
    }
    if (k === 'fps') { definirFps(val); return; }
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

  window.__painelLR = { iniciar, parar, castelo, contas, estado, abrir, mostrar: () => abrir(secao) };
  renderizar();
})();
