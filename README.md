# Roube-um-pet

Jogo 3D de navegador feito com HTML, JavaScript e Three.js. O projeto pode ser servido como site estático e oferece salas online para até seis pessoas. A versão atual inclui a expansão da zona Infinito, com ovos, pets, chefe, esteiras e multiplicadores novos.

## Jogar com amigos

1. Abra o site e informe um nome de 2 a 20 caracteres.
2. Toque em **Criar sala** e compartilhe o código de seis caracteres com seus amigos.
3. Seus amigos informam o nome, digitam o código e tocam em **Entrar**.
4. Quando todos estiverem conectados, cada pessoa toca em **Jogar**.

O multiplayer compartilha presença, posição, direção e indicação de ovo carregado dos avatares. Ovos criados pelo painel administrativo enquanto se está em uma sala são compartilhados: spawn, coleta, devolução, atualização e remoção são replicados, inclusive para a zona Infinito e o novo tipo raro Infinity. Eventos administrativos e ciclo dia/noite são sincronizados para todos na sala, com o anfitrião coordenando os relógios e enviando o estado inicial a quem entrar depois.

A economia, inventário, pets, ovos normais do mapa e progresso de cada jogador continuam individuais. As salas aceitam até seis pessoas e expiram após seis horas sem atividade. O botão de tela cheia continua disponível durante a partida.

## Executar localmente

O projeto não usa etapa de build. Com Python instalado, rode na raiz do repositório:

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000`. O jogo carrega Three.js, Supabase JS e a fonte Fredoka de CDNs, por isso o navegador precisa de acesso à internet.

## Supabase

O multiplayer está conectado ao projeto Supabase `cidade-livre`. O cliente usa uma chave publicável e autenticação anônima; não coloque chaves `service_role` no navegador.

A migration `supabase/migrations/20270101_roube_pet_multiplayer_rooms.sql` cria as tabelas de salas e participantes, funções RPC e políticas RLS para canais privados Realtime. Ela já foi aplicada ao projeto; a atualização do jogo não exige uma migration nova.

Para instalar em outro projeto Supabase, habilite **Anonymous Sign-Ins** na autenticação e execute a migration no SQL Editor. Atualize a URL e a chave publicável no início de `multiplayer.js`. Não use uma chave secreta no frontend.

## Publicar no Vercel

O projeto é estático. Importe este repositório no Vercel como projeto **Other**, sem comando de build, usando a raiz do repositório como diretório de saída. Se o GitHub estiver conectado ao Vercel, atualizações enviadas à branch principal podem gerar um novo deployment automaticamente.
