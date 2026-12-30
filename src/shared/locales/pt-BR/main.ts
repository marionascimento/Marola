export const main: Record<string, string> = {
  // Menu bar icon and app menu
  'Stop meeting': 'Parar a reunião',
  'Start meeting': 'Iniciar reunião',
  'Record: {title}': 'Gravar: {title}',
  Recording: 'Gravando',
  'Open Marola': 'Abrir o Marola',
  'Copy last dictation': 'Copiar o último ditado',
  'Quit Marola': 'Sair do Marola',
  'Close window': 'Fechar a janela',

  // Windows
  'Marola call alert': 'Aviso de call do Marola',
  'Marola dictation': 'Ditado do Marola',

  // Recording and transcription
  'New meeting': 'Nova reunião',
  'A meeting is already in progress.': 'Já existe uma reunião em andamento.',
  'This meeting is still recording.': 'Esta reunião ainda está gravando.',
  'Stop the meeting before deleting it.': 'Pare a reunião antes de excluí-la.',
  'Download the transcription model first.': 'Baixe o modelo de transcrição primeiro.',
  'The transcription model is not ready yet.': 'O modelo de transcrição ainda não está pronto.',
  'the file arrived damaged': 'o arquivo chegou corrompido',
  'Parakeet Ultra transcriber not found. Run: npm run native:build':
    'Transcritor do Parakeet Ultra não encontrado. Rode: npm run native:build',
  'No permission to use the microphone. Allow it in System Settings > Privacy & Security > Microphone.':
    'Sem permissão para o microfone. Libere em Ajustes do Sistema > Privacidade e Segurança > Microfone.',
  'No permission to use the microphone. In Windows Settings > Privacy & security > Microphone, allow desktop apps to use it.':
    'Sem permissão para usar o microfone. Em Configurações do Windows > Privacidade e segurança > Microfone, permita o acesso dos aplicativos da área de trabalho.',
  'Could not capture the system audio: {error}.': 'Não foi possível capturar o áudio do sistema: {error}.',
  'macOS did not allow system audio. Allow it in System Settings > Privacy & Security > Screen & System Audio Recording, in the "System Audio Recording Only" section, and start the meeting again.':
    'O macOS não liberou o áudio do sistema. Libere em Ajustes do Sistema > Privacidade e Segurança > Gravação do Áudio do Sistema e da Tela, na seção "Apenas Gravação do Áudio do Sistema", e inicie a reunião de novo.',
  'System audio capturer not found. Run: npm run native:build':
    'Capturador de áudio do sistema não encontrado. Rode: npm run native:build',
  'System audio capturer: {message}': 'capturador de áudio do sistema: {message}',
  'Parakeet Ultra did not get ready in time': 'o Parakeet Ultra não ficou pronto a tempo',
  'Parakeet Ultra is not running': 'o Parakeet Ultra não está rodando',
  'Transcription closed': 'transcrição encerrada',
  'The transcription process exited (code {code})': 'processo de transcrição terminou (código {code})',
  'The transcription process is not running': 'processo de transcrição não está rodando',
  '{helper} exited (code {code})': '{helper} terminou (código {code})',

  // Dictation
  'No Accessibility permission': 'Sem a permissão de Acessibilidade',
  'marola-dictation not found (run npm run native:build)': 'marola-dictation não encontrado (rode npm run native:build)',
  'Password field: dictation does not write here': 'Campo de senha: o ditado não escreve aqui',
  'Could not transcribe the dictation': 'Não deu para transcrever o ditado',

  // Not found
  'Meeting {id} not found.': 'Reunião {id} não encontrada.',
  'Task {id} not found.': 'Pendência {id} não encontrada.',
  'Folder {id} not found.': 'Pasta {id} não encontrada.',

  // Folders and templates
  'Give the folder a name.': 'Dê um nome à pasta.',
  'The folder name can have up to 60 characters.': 'O nome da pasta pode ter até 60 caracteres.',
  'The folder description can have up to 300 characters.': 'A descrição da pasta pode ter até 300 caracteres.',
  'The template name can have up to 60 characters.': 'O nome do modelo pode ter até 60 caracteres.',
  'The meeting context can have up to 2,000 characters.': 'O contexto da reunião pode ter até 2.000 caracteres.',
  'A template can have up to 15 sections.': 'Um modelo pode ter até 15 seções.',
  'A section title can have up to 80 characters, and its instructions up to 600.':
    'O título de uma seção pode ter até 80 caracteres, e as instruções, até 600.',
  'Only built-in templates can be restored.': 'Só os modelos prontos podem ser restaurados.',
  'Built-in templates cannot be deleted, only restored.': 'Os modelos prontos não podem ser excluídos, só restaurados.',

  // Questions and Claude
  'Write a question.': 'Escreva uma pergunta.',
  'Wait for the previous answer to finish.': 'Espere a resposta anterior terminar.',

  // Invalid values
  'Invalid meeting id': 'id de reunião inválido',
  'Invalid folder id': 'id de pasta inválido',
  'Invalid template id': 'id de modelo inválido',
  'Invalid task id': 'id de pendência inválido',
  'Invalid task ids': 'ids de pendência inválidos',
  'Invalid Claude configuration directory.': 'Diretório de configuração do Claude inválido.',
  'Invalid Claude model.': 'Modelo do Claude inválido.',
  'Invalid transcription engine.': 'Motor de transcrição inválido.',
  'Invalid vocabulary.': 'Vocabulário inválido.',
  'Invalid value for the menu bar icon.': 'Valor inválido para o ícone da barra de menus.',
  'Invalid value for opening at login.': 'Valor inválido para abrir junto com o Mac.',
  'Invalid value for the call alerts.': 'Valor inválido para os avisos de call.',
  'Invalid value for stopping at the end of the call.': 'Valor inválido para parar no fim da call.',
  'Invalid value for the Meet names.': 'Valor inválido para os nomes do Meet.',
  'Invalid dictation.': 'Ditado inválido.',
  'Invalid dictation settings.': 'Configuração do ditado inválida.',
  'Invalid value for dictation.': 'Valor inválido para o ditado.',
  'Invalid dictation key.': 'Tecla do ditado inválida.',
  'Invalid dictionary.': 'Dicionário inválido.',
  'Invalid dictation styles.': 'Estilos do ditado inválidos.'
}
