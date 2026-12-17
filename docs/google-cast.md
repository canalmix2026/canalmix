# Transmissão para TV

O CanalMix usa o Google Cast Web Sender SDK e o Default Media Web Receiver (`CC1AD845`). O Cast fica habilitado automaticamente para fontes de mídia direta: link direto, HLS, MPEG-DASH e MPEG-TS. Ele envia à TV a URL da opção atual do canal e informa a transmissão como ao vivo.

O formato é identificado pela extensão da URL e pelo tipo de player. Links nativos sem extensão reconhecida são tratados como MP4. Não há configuração de Cast no cadastro do canal.

Páginas incorporadas e páginas externas não são fontes diretas de mídia e não podem ser enviadas como vídeo ao receptor. URLs transmitidas precisam ser HTTPS e publicamente acessíveis pela TV. CORS, autenticação, codecs e compatibilidade do formato dependem da origem e do dispositivo.

## Navegadores e aparelhos

- Google Cast funciona em Chrome para computador e navegadores compatíveis em Android, com o site em HTTPS e a TV na mesma rede.
- Chrome no iPhone/iPad não oferece Google Cast Web Sender. No Safari, AirPlay depende do elemento de vídeo e da fonte.
- Descoberta DLNA/UPnP não está disponível em uma página web comum.

## Conferir em uma TV

1. Use um Chromecast, Google TV ou televisor com Google Cast na mesma rede do dispositivo de controle.
2. Abra o CanalMix em Chrome por HTTPS. `http://localhost` também é uma origem segura para desenvolvimento.
3. Abra um canal com uma fonte direta e toque em **Transmitir para TV**.
4. Escolha o receptor e confira reprodução, pausa, volume e desconexão.

Uma fonte que reproduz no navegador ainda pode falhar no receptor se a TV não conseguir acessar a URL ou não aceitar o formato.
