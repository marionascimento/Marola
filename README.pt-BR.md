<p align="center">
  <img src="resources/icon.png" width="96" alt="">
</p>

<h1 align="center">Marola</h1>

<p align="center">
  Notas de reunião para macOS e Windows. Transcritas no seu computador, escritas pela IA que você já usa.
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Português</strong>
</p>

![Uma reunião no Marola, com o resumo e os próximos passos](docs/images/meeting.pt-BR.png)

O Marola é uma alternativa de código aberto ao Granola. Ele ouve o seu microfone e o áudio da call, transcreve os dois no próprio computador e transforma as suas anotações e a transcrição num resumo com decisões e tarefas. Nenhum robô entra na reunião.

- **Transcrição local.** O Parakeet roda no seu computador: no Neural Engine de um Mac ou no processador de um PC. O áudio nunca sai dele.
- **A sua IA.** Use o Claude Code ou o Codex em que você já está logado, uma chave da Anthropic ou da OpenAI, ou um modelo local pelo Ollama ou LM Studio.
- **Suas anotações primeiro.** O que você escreve durante a reunião vira a base do resumo, e a IA completa o resto.
- **Servidor MCP.** Claude Code, Codex e outros agentes podem ler as suas reuniões e atualizar as suas pendências.
- **Quem disse o quê.** As vozes são separadas depois da call e ganham nome pela aba do Google Meet ou do Teams no Chrome.
- **O resto do dia.** Agenda, aviso de call, pastas, pendências de todas as reuniões, perguntas sobre reuniões passadas, modelos de nota e ditado por voz em qualquer app.

A interface está em inglês e português do Brasil. A transcrição aceita os 25 idiomas europeus do Parakeet; o mais usado até aqui é o português.

> [!NOTE]
> O Marola é novo, está em beta e é feito por uma pessoa. No Windows ele grava, transcreve e escreve as notas; agenda, aviso de call, ditado e separação de vozes por enquanto só existem no Mac.

## Baixar

| Sistema | Arquivo |
|---|---|
| Windows 10 ou 11, 64 bits | [Instalador (.exe)](https://github.com/marionascimento/Marola/releases/download/v0.2.0-beta.1/Marola-Setup-0.2.0-beta.1-windows-x64.exe) · [Portátil (.zip)](https://github.com/marionascimento/Marola/releases/download/v0.2.0-beta.1/Marola-0.2.0-beta.1-windows-x64.zip) |
| Mac com Apple Silicon, macOS 14.2 ou mais novo | [Imagem de disco (.dmg)](https://github.com/marionascimento/Marola/releases/download/v0.2.0-beta.1/Marola-0.2.0-beta.1-macos-arm64.dmg) |

Os arquivos ainda não são assinados pela Microsoft nem pela Apple, então o sistema mostra um aviso ao abrir. [Veja antes como conferir e abrir](docs/install.pt-BR.md).

Para as notas você também precisa de um destes: [Claude Code](https://code.claude.com/docs), [Codex CLI](https://github.com/openai/codex), uma chave de API ou um servidor de modelo local.

## Compilar a partir do código

Num Mac (para Windows, veja o [CONTRIBUTING.md](CONTRIBUTING.md#on-windows)), você precisa de:

- Um Mac com Apple Silicon e macOS 14.2 ou mais novo
- [Node.js](https://nodejs.org) 22.13 ou mais novo
- Xcode ou as ferramentas de linha de comando dele, com Swift 5.10 ou mais novo (`xcode-select --install`)
- Uns 2 GB livres em disco

```bash
git clone https://github.com/marionascimento/Marola.git
cd Marola
npm install
npm run native:build       # executáveis em Swift: áudio do sistema, transcrição, agenda...
scripts/make-cert.sh       # opcional: um certificado local, para o macOS lembrar as permissões
```

Para testar sem instalar:

```bash
npm run start:mac
```

Ou para instalar como app:

```bash
npm run package
ditto dist/mac-arm64/Marola.app /Applications/Marola.app
```

O `make-cert.sh` cria um certificado autoassinado num keychain próprio, só para assinar o Marola no seu Mac. Sem ele, o macOS pede as permissões de novo a cada build.

## A primeira reunião

1. Na primeira vez, o Marola baixa o modelo de transcrição (uns 630 MB) e pergunta qual IA usar. **Testar** confere se ela responde.
2. Clique em **Nova reunião**, ou em **Gravar** no aviso que aparece quando uma call abre o microfone.
3. No Mac, permita o microfone e o áudio do sistema quando o macOS pedir. O Marola não pede gravação de tela.
4. Anote o que importa para você. Quando a call termina, a gravação para e as notas são escritas.

Use fone de ouvido: sem ele, a voz dos outros vaza para o seu microfone.

O [guia](docs/guide.md) (em inglês) cobre todo o resto.

> [!IMPORTANT]
> O Marola não avisa as outras pessoas de que estão sendo gravadas. Em muitos lugares você precisa do consentimento delas. Pedir é com você.

## Escolher a IA

| Opção | O que você precisa | Custo |
|---|---|---|
| Claude Code | `claude` instalado e logado | O seu plano do Claude |
| Codex | `codex` instalado e logado | O seu plano do ChatGPT |
| Anthropic | Chave de API | Por uso |
| OpenAI ou compatível | Chave de API, ou o endereço de um servidor local | Por uso, ou grátis se for local |

Com o Claude Code e o Codex, o Marola roda o programa oficial no seu computador, como você faria no terminal. Ele nunca lê nem guarda o seu login. Quem define se o plano cobre esse uso são os termos de cada empresa, que podem mudar: na dúvida, ou para trabalho com exigências formais, use uma chave de API. As chaves são criptografadas com uma chave guardada pelo sistema.

## Servidor MCP

Deixe os seus agentes lerem as reuniões e cuidarem das pendências, com o app aberto ou fechado. Depois de `npm run build`:

```bash
claude mcp add marola --scope user -- node "$PWD/out/main/mcp.js"
codex mcp add marola -- node "$PWD/out/main/mcp.js"
```

Aí é só pedir coisas como "o que eu devo ao projeto Acme esta semana?" ou "marca como feita a tarefa do orçamento". As [ferramentas estão no guia](docs/guide.md#mcp-server).

## Privacidade

O áudio, as transcrições e as notas ficam numa pasta do seu computador. O **texto** de uma reunião vai para a IA que você escolheu, quando ela escreve as notas ou responde a uma pergunta; com um modelo local, não vai para lugar nenhum. Não há conta, servidor nem telemetria. Detalhes em [PRIVACY.md](PRIVACY.md) (em inglês).

## Contribuir

Relatos de bugs, ideias, traduções e código são bem-vindos, em inglês ou português: comece pelo [CONTRIBUTING.md](CONTRIBUTING.md). Para problemas de segurança, veja o [SECURITY.md](SECURITY.md).

## Créditos e licença

[MIT](LICENSE) © Mario Nascimento.

A transcrição é trabalho de outras pessoas: o Parakeet, da NVIDIA; o Parakeet Ultra, da Moondream; a versão Core ML dele e o [FluidAudio](https://github.com/FluidInference/FluidAudio), da FluidInference; e o [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). Os modelos têm licença CC-BY-4.0. A lista completa está em [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

O Marola não tem ligação com Granola, Anthropic, OpenAI, Google ou Microsoft.
