/**
 * Tarefas do teste. Cada uma prepara a pasta, pede algo ao Claude e confere o resultado por código.
 *
 * `referencia` grava a resposta certa sem chamar o modelo, para provar que o corretor funciona
 * (node bench/rodar.mjs --conferir) antes de gastar cota.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const read = (dir, f) => fs.readFileSync(path.join(dir, f), 'utf8');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const answer = (dir) => JSON.parse(read(dir, 'resposta.json').replace(/^\uFEFF/, ''));

const METHODS = {
  'commander.missingArgument': 'missingArgument',
  'commander.optionMissingArgument': 'optionMissingArgument',
  'commander.missingMandatoryOptionValue': 'missingMandatoryOptionValue',
  'commander.conflictingOption': '_conflictingOption',
  'commander.excessArguments': '_excessArguments',
  'commander.unknownCommand': 'unknownCommand',
};
const ERRORS = ['connect ECONNREFUSED 10.0.0.5:5432', 'timeout ao consultar estoque', 'pagamento recusado pelo emissor'];

/** Erro proposital em lib/command.js: a opção variádica deixa de acumular e fica só o último valor. */
const BROKEN = ['val !== null && option.variadic', 'val !== null && option.negate'];

/** Resposta esperada de `pesquisar`, tirada dos próprios arquivos do projeto. */
function esperadoPesquisar(dir) {
  const files = fs
    .readdirSync(path.join(dir, 'tests'))
    .filter((f) => fs.statSync(path.join(dir, 'tests', f)).isFile())
    .sort();
  return Object.fromEntries(
    Object.entries(METHODS).map(([code, metodo]) => [
      code,
      { metodo, testes: files.filter((f) => read(dir, `tests/${f}`).includes(code)).map((f) => `tests/${f}`) },
    ]),
  );
}

/** Resposta esperada de `dados`, calculada do CSV e do log. */
function esperadoDados(dir) {
  const csv = read(dir, 'vendas.csv').split('\n').slice(1).map((l) => l.split(';'));
  const errors = read(dir, 'servidor.log')
    .split('\n')
    .filter((l) => l.includes(' ERROR '))
    .map((l) => l.split(' ERROR ')[1]);
  const count = (m) => errors.filter((e) => e === m).length;
  const maior = Math.max(...ERRORS.map(count));
  return {
    linhas: csv.length,
    colunas: ['id', 'uf', 'valor', 'situacao'],
    maiorValor: Math.max(...csv.map((r) => Number(r[2]))),
    situacaoVazia: csv.filter((r) => !r[3]).length,
    erros: errors.length,
    // Empate é possível: vale qualquer mensagem que apareça o número máximo de vezes.
    erroMaisComum: ERRORS.filter((e) => count(e) === maior),
  };
}


export const TASKS = {
  corrigir: {
    prepare(dir) {
      const file = path.join(dir, 'lib', 'command.js');
      const code = fs.readFileSync(file, 'utf8');
      const broken = code.replace(BROKEN[0], BROKEN[1]);
      if (broken === code) throw new Error('trecho a quebrar não encontrado');
      fs.writeFileSync(file, broken);
    },
    prompt:
      "Neste projeto, `program.option('--tag <nomes...>')` com os argumentos `--tag a b c` deveria dar `program.opts().tag` igual a ['a','b','c'], mas vem só 'c'. Encontre a causa em lib/ e corrija com a menor mudança possível. Confira rodando um script com node. Não instale dependências.",
    check(dir) {
      const script = `const {Command}=require('./index.js');const p=new Command().option('--tag <n...>').option('--no-cor').option('--um <v>');p.parse(['--tag','a','b','c','--um','1','--um','2','--no-cor'],{from:'user'});process.stdout.write(JSON.stringify(p.opts()))`;
      const r = spawnSync(process.execPath, ['-e', script], { cwd: dir, encoding: 'utf8' });
      let opts = {};
      try {
        opts = r.status === 0 ? JSON.parse(r.stdout) : {};
      } catch {
        return false;
      }
      return same([opts.tag, opts.um, opts.cor], [['a', 'b', 'c'], '2', false]);
    },
    referencia(dir) {
      const file = path.join(dir, 'lib', 'command.js');
      const code = fs.readFileSync(file, 'utf8');
      if (!code.includes(BROKEN[1])) throw new Error('defeito não aplicado; não há o que reverter');
      fs.writeFileSync(file, code.replace(BROKEN[1], BROKEN[0]));
    },
  },

  pesquisar: {
    prepare() {},
    prompt:
      `Para cada um destes códigos de erro, descubra o nome do método de lib/command.js que o gera e quais arquivos de tests/ mencionam o código: ${Object.keys(METHODS).join(', ')}. ` +
      'Grave resposta.json na raiz, no formato {"codigo": {"metodo": "nome", "testes": ["tests/arquivo.js"]}}, com os testes em ordem alfabética.',
    check(dir) {
      const got = answer(dir);
      const want = esperadoPesquisar(dir);
      return Object.entries(want).every(([code, expected]) => {
        const mine = got[code];
        return mine?.metodo === expected.metodo && same([...(mine.testes ?? [])].sort(), expected.testes);
      });
    },
    referencia(dir) {
      fs.writeFileSync(path.join(dir, 'resposta.json'), JSON.stringify(esperadoPesquisar(dir), null, 2) + '\n');
    },
  },

  dados: {
    prepare(dir) {
      const rows = Array.from({ length: 20_000 }, (_, i) => `${i + 1};${['SP', 'RJ', 'MG', 'PR'][(i * 7) % 4]};${(i * 37) % 900};${i % 11 ? 'pago' : ''}`);
      fs.writeFileSync(path.join(dir, 'vendas.csv'), ['id;uf;valor;situacao', ...rows].join('\n'));
      const log = Array.from({ length: 6000 }, (_, i) => {
        const time = new Date(Date.UTC(2026, 0, 5) + i * 700).toISOString();
        return i % 97 === 5 ? `${time} ERROR ${ERRORS[i % 5 === 0 ? 1 : i % 7 === 0 ? 2 : 0]}` : `${time} INFO  GET /pedidos/${i} 200 ${(i * 13) % 300}ms`;
      });
      fs.writeFileSync(path.join(dir, 'servidor.log'), log.join('\n'));
    },
    prompt:
      'Analise vendas.csv e servidor.log, na raiz. Grave resposta.json com: "linhas" (linhas de dados do CSV), "colunas" (nomes, na ordem), "maiorValor" (maior número da coluna valor), "situacaoVazia" (linhas sem situacao), "erros" (total de linhas ERROR no log) e "erroMaisComum" (a mensagem de erro mais frequente, sem horário nem nível).',
    check(dir) {
      const got = answer(dir);
      const want = esperadoDados(dir);
      return (
        same(
          [got.linhas, got.colunas, got.maiorValor, got.situacaoVazia, got.erros],
          [want.linhas, want.colunas, want.maiorValor, want.situacaoVazia, want.erros],
        ) && want.erroMaisComum.includes(got.erroMaisComum)
      );
    },
    referencia(dir) {
      const want = esperadoDados(dir);
      fs.writeFileSync(path.join(dir, 'resposta.json'), JSON.stringify({ ...want, erroMaisComum: want.erroMaisComum[0] }, null, 2) + '\n');
    },
  },
};

/** Grava a resposta certa da tarefa sem chamar o modelo. Usado por --conferir. */
export function escreverReferencia(name, dir) {
  TASKS[name].referencia(dir);
}

/** Grava uma resposta parecida com a certa, mas errada, para provar que o corretor reprova. */
export function escreverRespostaErrada(name, dir) {
  const file = path.join(dir, 'resposta.json');
  if (name === 'corrigir') {
    // Correção exagerada, das que acontecem de verdade: toda opção repetida passa a acumular,
    // então `--um 1 --um 2` vira ['1','2'] em vez de '2'.
    // Parte do código já corrigido (o defeito original não existe mais neste ponto).
    const file = path.join(dir, 'lib', 'command.js');
    const code = fs.readFileSync(file, 'utf8');
    if (!code.includes(BROKEN[0])) throw new Error('esperava o código corrigido para estragar de outro jeito');
    fs.writeFileSync(file, code.replace(BROKEN[0], 'val !== null'));
    return;
  }
  const certo = name === 'dados' ? esperadoDados(dir) : esperadoPesquisar(dir);
  const body = name === 'dados' ? { ...certo, erroMaisComum: certo.erroMaisComum[0], erros: certo.erros + 1 } : {
    ...certo,
    [Object.keys(certo)[0]]: { ...certo[Object.keys(certo)[0]], metodo: 'metodoErrado' },
  };
  fs.writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
}
