# Auditoria técnica — OFICINA

Data da auditoria: 26/07/2026

## Resumo executivo

O repositório publicado está em um estágio mais avançado que a cópia antiga localizada no
Desktop. A versão atual já possui frontend em React/TypeScript, API serverless, PostgreSQL com
Prisma, autenticação JWT, upload de imagens, PDF, testes unitários, CI e deploy.

O projeto já pode ser apresentado em processos seletivos. O foco agora não é reescrevê-lo, mas
reduzir riscos, aumentar a cobertura dos fluxos principais e deixar as decisões técnicas fáceis
de avaliar.

## Pontos fortes encontrados

- arquitetura full-stack funcional;
- persistência PostgreSQL e isolamento dos dados por organização;
- validação de entrada com Zod;
- autenticação e verificação de propriedade nos endpoints;
- interface responsiva e deploy público;
- 38 testes existentes no início da auditoria;
- pipeline de lint, testes, cobertura e build;
- documentação de instalação e variáveis de ambiente;
- geração de PDF e upload de fotos, que diferenciam o projeto de um CRUD básico.

## Achados e plano priorizado

| Prioridade | Achado | Risco/impacto | Tratamento |
|---|---|---|---|
| P0 | A API aceitava qualquer origem terminada em `.vercel.app` | Sites não autorizados poderiam chamar a API pelo navegador | Corrigido: allowlist exata e `ALLOWED_ORIGINS` |
| P0 | JWT possuía segredo padrão mesmo em produção | Deploy mal configurado poderia emitir tokens previsíveis | Corrigido: produção falha sem `JWT_SECRET` |
| P0 | Dependências de teste tinham vulnerabilidade crítica | Risco na cadeia de desenvolvimento/CI | Corrigido: Vite/Vitest atualizados; auditoria de produção zerada |
| P1 | Cadastro aceitava senha com seis caracteres | Política fraca para novas contas | Corrigido: mínimo de oito caracteres |
| P1 | Emails e placas não eram normalizados de forma consistente | Duplicidades e falhas de busca | Corrigido com normalização via Zod |
| P1 | CORS e respostas não aplicavam cabeçalhos defensivos | Menor proteção contra usos indevidos no navegador | Corrigido com headers de segurança e `no-store` |
| P1 | Upload aceitava correspondência parcial do MIME e corpo vazio | Validação de arquivo permissiva | Corrigido com MIME exato e rejeição de arquivo vazio |
| P1 | Não havia contrato OpenAPI | Integração e avaliação técnica mais difíceis | Corrigido em `docs/openapi.yaml` |
| P1 | Lint concluía com dois avisos de Fast Refresh | Qualidade do pipeline abaixo de “zero warnings” | Corrigido separando hooks e variantes |
| P1 | Utilitários de autenticação não tinham testes | Regressões em senha/JWT poderiam passar no CI | Corrigido com testes dedicados |
| P2 | CRUDs não possuíam testes de integração contra PostgreSQL | Regressões de persistência dependiam de teste manual | Corrigido com PostgreSQL 16 efêmero local/CI |
| P2 | Listagens não tinham paginação ou filtros no backend | Crescimento dos dados degradaria a API e exigiria filtragem no navegador | Corrigido com paginação opcional, limite máximo e filtros por recurso |
| P2 | Respostas de erro variavam entre endpoints | Frontend e integrações precisavam tratar formatos diferentes | Corrigido com códigos, mensagens, detalhes e header `Allow` centralizados |
| P2 | Não havia cenário de demonstração reproduzível | Avaliadores precisavam cadastrar tudo manualmente | Corrigido com seed idempotente e protegido em produção |
| P2 | Fluxos críticos não possuíam E2E | Login, cadastro, OS, status e PDF dependiam de teste manual | Corrigido com Playwright, Chromium e PostgreSQL efêmero local/CI |
| P2 | Enum de status da API divergia dos valores da interface | Após atualizar para `EmAndamento`, o seletor mostrava `Aberta` e o dashboard contava incorretamente | Corrigido com adaptador central e teste de regressão |
| P2 | O chunk de PDF era importado ao renderizar cada ordem | Cerca de 1,4 MB eram carregados mesmo sem intenção de gerar documento | Corrigido: import dinâmico somente após `Preparar PDF`, verificado no E2E |
| P2 | Logs não possuíam formato ou correlação consistentes | Investigar uma falha serverless exigia combinar mensagens manuais | Corrigido com logs JSON, `X-Request-Id`, status, rota e duração |
| P1 | Logging direto poderia receber objetos com credenciais | Tokens ou senhas poderiam aparecer nos logs durante uma exceção | Corrigido com sanitização recursiva e testes de não vazamento |
| P2 | Não havia endpoint de saúde | Deploy e banco não podiam ser monitorados de forma automatizada | Corrigido em `GET /api/health`, sem exposição de detalhes internos |
| P2 | Não havia rate limiting distribuído no login/cadastro | Tentativas automatizadas dependiam apenas da proteção da plataforma | Corrigido com janela deslizante Upstash, fallback local explícito e headers HTTP |
| P3 | JWT ficava em `localStorage` | Um XSS teria acesso ao token | Corrigido com cookie HttpOnly, Secure/SameSite e CSRF vinculado à sessão |
| P3 | Não havia organizações e papéis de funcionários | Uma conta representava uma oficina e não permitia colaboração segura | Corrigido com organizações, memberships, convites, RBAC central e isolamento por `organizationId` |

## Fases de evolução

### Fase 1 — concluída nesta auditoria

- hardening de autenticação, CORS e upload;
- atualização segura da toolchain;
- auditoria de dependências de produção sem vulnerabilidades;
- contrato OpenAPI;
- lint sem avisos;
- testes dos helpers de autenticação;
- atualização da documentação.

### Fase 2 — concluída

- [x] banco PostgreSQL efêmero para testes;
- [x] testes de integração dos endpoints e isolamento por usuário;
- [x] seed de demonstração reproduzível;
- [x] paginação e filtros no backend;
- [x] tratamento centralizado de erros e métodos HTTP.

### Fase 3 — portfólio avançado

- [x] Playwright para login → cliente → veículo → ordem → status → PDF;
- [x] evidências automáticas de falha (trace, screenshot e vídeo);
- [x] execução E2E isolada no CI;
- [x] carregamento realmente sob demanda do gerador de PDF;

- [x] observabilidade, logs estruturados, correlação e health check;
- [x] rate limiting distribuído e proteção contra força bruta;
- [x] cookie HttpOnly e proteção CSRF;
- [x] organizações, convites, troca de oficina, papéis e permissões;
- [x] PWA instalável com shell offline, ícones e atualização controlada;
- [x] backup PostgreSQL criptografado, checksum, retenção e restore drill no CI.

## Critério de pronto para currículo

O projeto pode ser apresentado quando os comandos abaixo passarem e o deploy estiver funcional:

```bash
npm ci
npm run test:coverage
npm run check:all
```

No currículo, descreva o projeto com resultados verificáveis:

> Sistema full-stack para gestão de oficinas, com React e TypeScript, API serverless,
> PostgreSQL/Prisma, arquitetura multi-tenant, RBAC com três papéis, autenticação em cookie
> HttpOnly e CSRF, validação Zod, upload de imagens, geração de PDF, testes automatizados e
> CI no GitHub Actions.
