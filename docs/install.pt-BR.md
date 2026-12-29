# Instalar os arquivos para baixar

[English](install.md) · **Português**

Os arquivos ficam em [Releases](https://github.com/marionascimento/Marola/releases). Eles ainda não são assinados pela Microsoft nem pela Apple ([#10](https://github.com/marionascimento/Marola/issues/10)), então o sistema mostra um aviso antes de abrir. O aviso quer dizer que ele não sabe quem fez o arquivo, não que encontrou algo errado. Se preferir não passar por ele, [compile a partir do código](../README.pt-BR.md#compilar-a-partir-do-código).

Baixe só deste repositório e, se puder, confira o arquivo antes.

## Conferir o arquivo

**Checksum.** Compare o resultado com a linha do mesmo arquivo em `SHA256SUMS.txt`, na release.

```powershell
Get-FileHash .\Marola-Setup-*.exe     # Windows, no PowerShell
```

```bash
shasum -a 256 Marola-*.dmg            # macOS
```

**Origem.** Cada arquivo tem um [atestado](https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations) que o GitHub assina ao gerar o arquivo. Com o [GitHub CLI](https://cli.github.com):

```bash
gh attestation verify <arquivo> --repo marionascimento/Marola
```

Ele confirma que o arquivo foi gerado pelo processo automático deste repositório, a partir do código público, e não mudou depois. Não é uma assinatura que o Windows ou o macOS reconheçam, então os avisos são os mesmos.

## Windows

Windows 10 ou 11, 64 bits.

1. Se o navegador segurar o download, escolha manter o arquivo.
2. Abra o `Marola-Setup-...exe`. Se aparecer "O Windows protegeu o computador", clique em **Mais informações** e depois em **Executar assim mesmo**.
3. O Marola é instalado só para o seu usuário, sem senha de administrador, e abre.

No Windows 11, o **Controle Inteligente de Aplicativos** pode bloquear apps sem assinatura, sem opção de liberar só um. Não o desligue por causa do Marola: espere a versão assinada. Um computador da empresa também pode bloquear: fale com quem cuida dele.

**Sem instalar:** extraia o `.zip` inteiro numa pasta e abra o `Marola.exe`. As reuniões e o modelo vão para `%APPDATA%\marola`, não para essa pasta.

**Para remover:** Configurações > Aplicativos. As reuniões e o modelo continuam em `%APPDATA%\marola`; apague essa pasta para eliminá-los também.

## macOS

Um Mac com Apple Silicon e macOS 14.2 ou mais novo.

1. Abra o `.dmg` e arraste o Marola para **Aplicativos**.
2. Abra o Marola. O macOS diz que não conseguiu verificar o app: feche o aviso.
3. Em **Ajustes do Sistema > Privacidade e Segurança**, perto do fim, clique em **Abrir Mesmo Assim** ao lado do Marola e confirme.

Enquanto o app não for assinado pela Apple, o macOS pode pedir de novo as permissões de microfone e áudio do sistema a cada atualização.

**Para remover:** jogue o Marola no Lixo. As reuniões e o modelo continuam em `~/Library/Application Support/marola`.
