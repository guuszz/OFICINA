# Plano de backup e recuperação

## Objetivos

| Cenário | RPO alvo | RTO alvo |
|---|---:|---:|
| Backup lógico automatizado | até 24 horas | até 60 minutos |
| Provedor com PITR habilitado | até 5 minutos | até 30 minutos |

- **RPO**: quantidade máxima de dados que pode ser perdida.
- **RTO**: tempo máximo pretendido para restaurar o serviço.

O dump lógico diário complementa — não substitui — snapshots/PITR oferecidos pelo provedor
PostgreSQL. O formato customizado do `pg_dump` é comprimido, portável e restaurado com
`pg_restore`.

## Controles implementados

- dump PostgreSQL no formato customizado;
- criptografia AES-256-GCM obrigatória em produção;
- checksum SHA-256 do arquivo final;
- metadados com data, tamanho, banco, formato e ferramenta;
- credenciais passadas por variáveis `PG*`, nunca pela linha de comando;
- retenção local configurável, limitada ao diretório de backups;
- validação do arquivo com `pg_restore --list` antes da restauração;
- restauração transacional, `--exit-on-error`, `--clean` e `--if-exists`;
- confirmação explícita do nome do banco;
- bloqueio adicional para restaurações em produção;
- restore drill automatizado no CI;
- workflow diário que guarda somente o arquivo criptografado por 14 dias.

## Configuração

Gere uma chave independente do `JWT_SECRET`:

```bash
openssl rand -base64 32
```

Configure:

```env
DATABASE_URL=postgresql://...
BACKUP_ENCRYPTION_KEY=chave-base64-de-32-bytes
BACKUP_DIR=backups
BACKUP_RETENTION_DAYS=30
```

No GitHub, crie os secrets:

- `PRODUCTION_DATABASE_URL`;
- `BACKUP_ENCRYPTION_KEY`.

O workflow `.github/workflows/backup.yml` roda diariamente às 03:17 UTC. Sem os secrets, ele
termina sem acessar banco algum e registra um aviso. A chave de criptografia não é incluída no
artifact e deve possuir uma cópia segura fora do GitHub; perder a chave torna o backup
irrecuperável.

## Criar um backup

```bash
npm run db:backup
```

São produzidos:

```text
backups/oficina-<data>.dump.enc
backups/oficina-<data>.dump.enc.json
```

O diretório e as extensões de backup são ignorados pelo Git.

## Restaurar com segurança

Restaure primeiro em um banco novo, nunca diretamente sobre produção:

```bash
RESTORE_DATABASE_URL="postgresql://.../oficina_restore"
RESTORE_CONFIRM="oficina_restore"
BACKUP_ENCRYPTION_KEY="..."
npm run db:restore -- backups/oficina-<data>.dump.enc
```

Depois:

1. confirme o checksum;
2. execute `npm run db:generate`;
3. valide login, clientes, veículos e ordens;
4. confira as contagens e uma amostra de registros;
5. só então altere `DATABASE_URL` da aplicação;
6. preserve o banco anterior até o aceite final.

Restauração direta em `NODE_ENV=production` também exige:

```env
ALLOW_PRODUCTION_RESTORE=1
```

## Restore drill

```bash
npm run test:backup
```

O teste cria o cenário demo, gera um backup criptografado, apaga os registros operacionais,
restaura o arquivo e compara as quantidades de usuários, organizações, membros, convites, clientes,
veículos e ordens. O banco e os arquivos temporários são removidos ao final.

Execute o drill:

- em toda alteração dos scripts de backup;
- no CI de cada pull request;
- pelo menos uma vez por mês com uma cópia recente de produção em ambiente isolado.

## Fotos no Vercel Blob

O dump PostgreSQL preserva `fotoUrl`, mas não contém os bytes das imagens. As fotos devem ter uma
política separada:

1. listar periodicamente `veiculos/` usando o SDK/CLI do Vercel Blob;
2. copiar ou baixar os objetos para um armazenamento independente;
3. manter o inventário com `pathname`, tamanho, data e `etag`;
4. após recuperação do banco, validar cada `fotoUrl` contra esse inventário.

Fotos são conteúdo complementar; clientes, veículos e ordens permanecem utilizáveis quando uma
imagem não está disponível. Para dados sensíveis, a evolução recomendada é migrar o store para
acesso privado antes da entrada em produção real.

## Responsabilidades operacionais

- verificar diariamente o resultado do workflow;
- investigar imediatamente backup ausente ou checksum inválido;
- rotacionar a chave de novos backups anualmente, preservando chaves antigas durante a retenção;
- não enviar dumps por email, chat ou repositório;
- revisar RPO/RTO quando o volume ou criticidade dos dados aumentar.
