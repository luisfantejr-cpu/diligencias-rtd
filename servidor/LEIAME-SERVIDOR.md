# Diligências RTD · servidor (login com 2 fatores e painel do gestor)

O app funciona de dois jeitos:

- **Modo local** (`config.js` em branco): os dados ficam só no aparelho e o acesso é por PIN. Serve para demonstração.
- **Modo servidor** (`config.js` preenchido): cada funcionário entra com e-mail, senha e código do aplicativo autenticador (2 fatores). As notificações, o registro de eventos, as rotas e a posição da equipe ficam no servidor, e o gestor acompanha tudo em `painel.html`, em tempo real.

## Fase de teste: Supabase na nuvem, plano gratuito

1. Crie o projeto em supabase.com, na região **South America (São Paulo)**.
2. Abra **SQL Editor**, cole todo o arquivo `servidor/schema.sql` e clique em **Run**. Pode rodar de novo sem problema.
3. Abra **Authentication › Sign In / Providers**:
   - deixe "Email" ativo;
   - se quiser, desligue "Confirm email" durante os testes.
4. Abra **Authentication › URL Configuration** e coloque o endereço do app em "Site URL" e em "Redirect URLs".
5. Abra **Project Settings › API**, copie a *Project URL* e a chave *anon / publishable* e coloque as duas em `config.js`.
6. Abra o app e crie a primeira conta. Ela vira **gestor** automaticamente. Os demais funcionários criam a própria conta e ficam aguardando até o gestor liberar o acesso no painel.

Use **somente dados fictícios** nesta fase. O plano gratuito pausa o projeto depois de 7 dias sem uso; para reativar, basta um clique no painel do Supabase.

## Fase final: servidor do cartório

O Supabase é código aberto e pode ser instalado no servidor do cartório com Docker. O guia oficial é "Self-Hosting with Docker" (supabase.com/docs/guides/self-hosting/docker). Passos:

1. A TI instala o Docker e o Supabase self-hosted e publica a API em HTTPS. Exemplo: `api-diligencias.<domínio do cartório>`.
2. A TI publica o app (os arquivos desta pasta) em HTTPS. Exemplo: `diligencias.<domínio do cartório>`.
3. No novo servidor, roda-se `servidor/schema.sql` e o TOTP é ativado (`GOTRUE_MFA_TOTP_ENROLL_ENABLED=true` e `GOTRUE_MFA_TOTP_VERIFY_ENABLED=true`).
4. O `config.js` é atualizado com a URL e a chave pública do novo servidor.
5. Os dados do teste não precisam ser levados, porque são fictícios. Se precisar, eles saem por `pg_dump`.

## O que o banco garante

- **2 fatores obrigatório:** toda leitura e gravação exige uma sessão verificada com o código do autenticador (`aal2`). O app encerra a sessão a cada 12 horas.
- **Acesso por função:**
  - funcionário inativo não vê nada;
  - só o gestor libera acesso, muda cargo, vê a posição da equipe e exclui notificações;
  - a exclusão é lógica: a notificação fica marcada e continua guardada.
- **Registro de eventos:**
  - cada ato é gravado com o nome e o cargo tirados do cadastro, e com a data e a hora do servidor;
  - o registro é encadeado por SHA-256;
  - o banco bloqueia qualquer alteração ou exclusão;
  - o painel tem o botão "Conferir integridade".
- **Posição da equipe:** só é enviada enquanto o aviso de chegada ou a rota está ligado. Ao desligar, o painel mostra o funcionário como "fora de rota".
- **Anexos:** as digitalizações ficam em armazenamento privado, acessível só por link temporário (10 minutos).

## Pendências para o ambiente oficial (Prov. CNJ 213/2026 e NSCGJ-SP)

- Criptografar o cache que fica no celular para uso sem internet.
- Substituir os serviços públicos de mapa, rota e endereço (OpenStreetMap, OSRM e Nominatim, que ficam no exterior e não têm contrato) por um serviço contratado ou instalado no servidor do cartório.
- Assinar a certidão com assinatura eletrônica avançada ou ICP-Brasil.
- Guardar os registros por 5 anos, com backup do banco e uma política escrita.
- Incluir a cláusula de reversibilidade no contrato de hospedagem, se não for no próprio servidor.
