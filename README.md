# Roube-um-pet

Jogo 3D de navegador feito com HTML, JavaScript e Three.js. O projeto pode ser servido como site estático e oferece salas online para até seis pessoas.

## Jogar com amigos

1. Abra o site e informe um nome de 2 a 20 caracteres.
2. Toque em **Criar sala** e compartilhe o código de seis caracteres com seus amigos.
3. Seus amigos informam o nome, digitam o código e tocam em **Entrar**.
4. Quando todos estiverem conectados, cada pessoa toca em **Jogar**.

O multiplayer compartilha presença, posição, direção e indicação de ovo carregado dos avatares. Eventos administrativos e o ciclo dia/noite são sincronizados para todos na sala, com o anfitrião coordenando o relógio. Ovos criados pelo painel administrativo enquanto se está em uma sala são exibidos para os demais participantes; spawn, coleta, devolução e remoção desses ovos são replicados. Os ovos normais do mapa, guardiões, dinheiro, pets, inventário e progresso continuam individuais nesta versão. As salas aceitam até seis jogadores e expiram após seis horas sem atividade.

## Executar localmente

O projeto não usa etapa de build. Com Python instalado, rode na raiz do repositório:

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000`. O jogo carrega Three.js, Supabase JS e a fonte Fredoka de CDNs, por isso o navegador precisa de acesso à internet.

## Supabase

O multiplayer está conectado ao projeto Supabase `cidade-livre`. O cliente usa uma chave publicável e autenticação anônima; não coloque chaves `service_role` no navegador.

A migration `supabase/migrations/20270101_roube_pet_multiplayer_rooms.sql` cria as tabelas de salas e participantes, funções RPC e políticas RLS para canais privados Realtime. Ela foi aplicada ao projeto escolhido. As tabelas antigas de contas, salvamentos e placares não são alteradas por essa migration.

Para instalar em outro projeto Supabase, habilite **Anonymous Sign-Ins** na autenticação e execute a migration no SQL Editor. Atualize a URL e a chave publicável no início de `multiplayer.js`. Não use uma chave secreta no frontend.

## Publicar no Vercel

Importe este repositório no Vercel como projeto estático, usando a configuração **Other**. Não é necessário comando de build; use a raiz do repositório como diretório de saída. Cada atualização enviada à branch principal poderá gerar um novo deployment se o repositório estiver conectado ao Vercel.
