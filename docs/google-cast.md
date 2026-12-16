# Transmissão para TV

O CanalMix usa o Google Cast Web Sender SDK e o Default Media Web Receiver. O receptor padrão do Google é `CC1AD845`; não é necessário registrar um aplicativo para começar. Para usar um receptor personalizado, configure `NEXT_PUBLIC_GOOGLE_CAST_RECEIVER_ID` no ambiente de build e registre o receptor no Google Cast SDK Developer Console.

## Configuração por opção

No painel, edite um canal e configure cada opção em **Transmissão para TV**:

- Ative o Google Cast para a opção.
- Em HLS, DASH, MP4, WebM, Ogg ou MPEG-TS, deixe a URL de mídia vazia para usar a URL da própria opção, ou informe uma URL HTTPS direta autorizada.
- Para um player incorporado, informe uma URL HTTPS direta da mídia fornecida pelo provedor. O CanalMix nunca envia a URL da página do iframe como se fosse vídeo.
- Escolha o formato quando não for possível detectá-lo pela extensão da URL e indique se é ao vivo ou sob demanda.

URLs de mídia assinadas precisam continuar válidas quando a TV as abrir. O receptor busca a mídia diretamente na origem. Autenticação, CORS, codecs e suporte do modelo da TV são controlados pela origem e pelo dispositivo.

## Navegadores e aparelhos

- Google Cast: Chrome em computador e navegadores compatíveis em Android, com o site em HTTPS e o celular/computador e a TV na mesma rede.
- Chrome no iPhone/iPad não oferece Google Cast Web Sender. No Safari, AirPlay aparece somente quando o elemento de vídeo e a fonte oferecem suporte.
- Este repositório não contém um aplicativo Android ou iOS nativo. Portanto, não há SDK nativo nem ponte de WebView instalados.
- Descoberta DLNA/UPnP não está disponível em uma página web comum; televisores sem Google Cast ou AirPlay compatível não aparecem no seletor.

## Conferir em uma TV

1. Use um Chromecast, Google TV ou TV com Google Cast ligado à mesma rede do dispositivo de controle.
2. Abra o CanalMix em Chrome por HTTPS. `http://localhost` também é tratado pelo navegador como origem segura para desenvolvimento.
3. Abra um canal, selecione uma opção habilitada e toque em **Transmitir para TV**.
4. Escolha o receptor. Confirme no painel do CanalMix o nome da TV, o canal e o número da opção; teste play/pause, volume e desconexão.
5. Confira separadamente uma fonte HLS ou DASH com CORS permitido e um MP4 HTTPS. Players incorporados só devem ser testados quando o provedor fornecer uma URL direta de mídia autorizada.

Uma origem que toca no navegador ainda pode falhar no receptor: a TV precisa alcançar a URL sem cookies locais, autenticação interativa ou CORS bloqueado.
