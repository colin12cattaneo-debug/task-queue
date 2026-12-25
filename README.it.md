# task-queue

[English](README.md)

Una coda di task per Claude Code. Scrivi più task: quando Claude ne finisce uno,
passa al successivo. Se raggiungi il limite delle 5 ore del tuo piano, il task
resta in corso e Claude Code lo continua dopo il reset.

È un progetto indipendente, non realizzato da Anthropic.

## Installazione

Servono Node.js 18 o successivo e Claude Code 2.1.234 o successivo.

```
/plugin marketplace add colin12cattaneo-debug/task-queue
/plugin install task-queue@task-queue
```

Per provare una copia locale: `claude --plugin-dir /percorso/di/task-queue`

## Uso

```
/queue add Scrivi i test per il form di login, poi fai un commit
/queue add Correggi il formato delle date nel PDF, poi fai un commit
/queue start
```

| Comando | Cosa fa |
| :- | :- |
| `/queue add <task>` | Aggiunge un task, anche su più righe |
| `/queue` o `/queue list` | Mostra la coda |
| `/queue start` | Esegue la coda in questa sessione |
| `/queue stop` | Non avvia altri task |
| `/queue retry <n>` | Rimette un task in attesa |
| `/queue remove <n>` | Rimuove un task |
| `/queue clear` | Rimuove i task completati |

Nel terminale solo `/queue start` invia una richiesta a Claude; agli altri comandi risponde
il plugin. Le app di Claude nascondono le risposte dei plugin, quindi lì le ripete Claude,
con una piccola richiesta ogni volta.
Il terminale mostra queste risposte sotto la scritta "blocked by hook": è normale.

La coda è un file Markdown, `.claude/task-queue.md`, modificabile anche a mano:
`[ ]` in attesa, `[~]` in corso, `[x]` completato, `[!]` fallito.

Non mettere `.claude/task-queue.state.json` in git.

## Il limite delle 5 ore

L'attesa è gestita da Claude Code, non dal plugin
([documentazione](https://code.claude.com/docs/en/interactive-mode#wait-for-a-usage-limit-to-reset)).

- Funziona nelle sessioni interattive con abbonamento claude.ai, se in `/config`
  è attiva l'opzione `Continue automatically at usage limit` (lo è di default).
- Tieni aperta la sessione e il computer acceso. Dopo più di circa 30 minuti di
  sospensione potresti dover premere Invio.
- Dopo tre riprese automatiche Claude Code si ferma, finché non invii un messaggio.
- L'attesa non parte da sola se il reset è a più di 24 ore, come può accadere
  con il limite settimanale.

Se la sessione si chiude, riapri Claude Code nello stesso progetto ed esegui
`/queue start`: si riparte dal task interrotto.

## Da sapere

- **I permessi restano attivi.** Una richiesta di conferma ferma la coda finché non
  rispondi. Prima di allontanarti, autorizza i comandi necessari con `/permissions`.
- **Leggi la coda prima di avviarla** in un repository ricevuto da altri: i task
  sono istruzioni per Claude.
- I task condividono la stessa conversazione: tienili piccoli e chiedi un commit in ognuno.
- La coda gira in una sola sessione per progetto. Dopo un crash usa `/queue start --force`.
- Se Claude si ferma senza un risultato, il plugin glielo ricorda fino a tre volte,
  poi segna il task come fallito e prosegue.
- Se c'è un lavoro in background, la coda aspetta che finisca.

Licenza MIT.
