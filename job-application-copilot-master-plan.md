# Job Application Copilot - Master Plan

## 1. Visión del proyecto

Construir una aplicación que:
- busque empleos remotos en portales definidos
- evalúe si encajan con el perfil real del usuario
- elija el CV correcto
- complete postulaciones simples de forma autónoma
- registre todo lo que hace
- descarte vacantes donde el riesgo técnico o de idioma sea demasiado alto

La meta no es aplicar a todo.  
La meta es aplicar bien, con criterio, trazabilidad y automatización útil.

---

## 2. Principios del sistema

- priorizar calidad antes que volumen
- no mentir sobre experiencia
- no inflar inglés
- no aplicar a roles senior
- evitar formularios largos o flujos basura
- proteger al usuario de entrevistas donde quede mal parado
- dejar memoria y logs de cada decisión

---

## 3. Diagrama de arquitectura

```mermaid
flowchart TD
    A[User Profile] --> B[Scoring Engine]
    C[CV Variants] --> D[CV Selector]
    E[Job Sources] --> F[Job Ingestion Layer]
    F --> G[Normalization Layer]
    G --> B
    B --> H{Decision Engine}
    D --> H
    H -->|APPLY| I[Application Agent]
    H -->|SKIP| J[Discard Log]
    H -->|REVIEW| K[Human Review Queue]
    I --> L[Browser Automation]
    L --> M[LinkedIn]
    L --> N[Get on Board]
    I --> O[Application Log]
    O --> P[Dashboard]
    J --> P
    K --> P
    Q[Answer Bank] --> I
    R[Run Scheduler] --> F
    S[LLM Layer] --> B
    S --> D
    S --> I
```

---

## 4. Módulos principales

### 4.1 Profile Service
Responsable de guardar:
- nombre
- ubicación
- inglés
- roles objetivo
- skills
- seniority real
- límites
- proyectos destacados
- experiencia resumida

### 4.2 CV Service
Responsable de:
- guardar variantes de CV
- etiquetarlas por tipo
- decidir cuál usar según la vacante

CVs esperados:
- automation en
- automation es
- data en
- data es

### 4.3 Job Source Layer
Responsable de:
- abrir portales
- buscar vacantes
- leer cards
- abrir detalles
- extraer datos estructurados

Fuentes iniciales:
- LinkedIn
- Get on Board

Fuentes futuras:
- Wellfound
- Torre
- Remotive

### 4.4 Normalization Layer
Convierte una vacante cruda en un formato común:
- title
- company
- location
- remote/hybrid/on-site
- seniority
- apply_type
- description
- language_requirement
- salary_range
- source
- source_job_id
- url

### 4.5 Scoring Engine
Decide:
- fit score
- riesgo técnico
- riesgo de idioma
- si vale la pena aplicar

Combina:
- reglas duras
- heurísticas
- razonamiento LLM

### 4.6 Decision Engine
Devuelve:
- `APPLY`
- `SKIP`
- `REVIEW`

Y además:
- CV recomendado
- motivo
- prioridad

### 4.7 Answer Bank
Banco de respuestas reutilizables para formularios:
- años de Excel
- años de Python
- salario esperado
- disponibilidad
- contractor
- work authorization
- inglés
- remoto
- start date

### 4.8 Application Agent
Hace la ejecución:
- abrir vacante
- verificar tipo de apply
- seleccionar CV
- responder preguntas
- revisar
- enviar
- abortar si el riesgo es alto

### 4.9 Run Logger
Registra:
- qué intentó
- qué aplicó
- qué descartó
- por qué
- errores
- screenshots

### 4.10 Dashboard
Muestra:
- vacantes encontradas
- vacantes descartadas
- postulaciones enviadas
- errores
- cola de revisión
- métricas por fuente

---

## 5. Modelo de base de datos

### 5.1 Tabla `profiles`
```txt
id
name
email
location
country
english_level
linkedin_url
github_url
portfolio_url
summary
created_at
updated_at
```

### 5.2 Tabla `profile_preferences`
```txt
id
profile_id
remote_only
allow_hybrid
max_seniority
min_salary_usd
preferred_roles_json
blocked_keywords_json
preferred_keywords_json
blocked_countries_json
notes
created_at
updated_at
```

### 5.3 Tabla `projects`
```txt
id
profile_id
name
category
summary
stack
evidence
priority
url
created_at
updated_at
```

### 5.4 Tabla `cv_variants`
```txt
id
profile_id
label
language
track
file_path
is_default
created_at
updated_at
```

### 5.5 Tabla `job_sources`
```txt
id
name
base_url
is_active
created_at
updated_at
```

### 5.6 Tabla `jobs`
```txt
id
source_id
source_job_id
title
company
location
work_mode
seniority
employment_type
salary_text
language_requirement
apply_type
description
url
posted_at
discovered_at
```

### 5.7 Tabla `job_scores`
```txt
id
job_id
profile_id
fit_score
technical_risk
english_risk
confidence
recommended_cv_variant_id
decision
reason
created_at
```

### 5.8 Tabla `applications`
```txt
id
job_id
profile_id
cv_variant_id
status
platform
applied_at
decision_reason
final_notes
```

### 5.9 Tabla `application_answers`
```txt
id
application_id
question_text
answer_text
answer_type
created_at
```

### 5.10 Tabla `run_logs`
```txt
id
run_id
job_id
step
status
message
screenshot_path
created_at
```

### 5.11 Tabla `runs`
```txt
id
mode
started_at
finished_at
status
jobs_scanned
jobs_applied
jobs_skipped
jobs_review
```

---

## 6. Estructura de carpetas recomendada

```txt
job-application-copilot/
├── app/
│   ├── dashboard/
│   ├── jobs/
│   ├── applications/
│   ├── settings/
│   └── api/
├── components/
│   ├── dashboard/
│   ├── jobs/
│   ├── applications/
│   └── shared/
├── lib/
│   ├── db/
│   ├── scoring/
│   ├── cv-selector/
│   ├── answer-bank/
│   ├── logger/
│   └── utils/
├── agents/
│   ├── linkedin/
│   ├── getonboard/
│   ├── shared/
│   └── prompts/
├── services/
│   ├── profile-service/
│   ├── job-source-service/
│   ├── scoring-service/
│   ├── application-service/
│   └── metrics-service/
├── workers/
│   ├── scheduler/
│   ├── job-ingestion/
│   ├── apply-runner/
│   └── cleanup/
├── data/
│   ├── seeds/
│   ├── examples/
│   └── fixtures/
├── docs/
│   ├── architecture.md
│   ├── decisions.md
│   ├── browser-flows.md
│   └── prompts.md
├── public/
│   ├── cvs/
│   └── screenshots/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── scripts/
│   ├── seed.ts
│   ├── run-once.ts
│   └── upload-cvs.ts
├── prisma/ or supabase/
├── .env
├── README.md
└── agent.md
```

---

## 7. Estados de una vacante

### Estado lógico de análisis
- `new`
- `normalized`
- `scored`
- `apply`
- `skip`
- `review`

### Estado de postulación
- `not_started`
- `started`
- `resume_selected`
- `questions_answered`
- `review_ready`
- `submitted`
- `aborted`
- `failed`

---

## 8. Reglas de decisión iniciales

### APPLY
- remoto real
- junior o semi senior bajo
- stack dentro del rango del perfil
- inglés razonable
- flujo simple

### SKIP
- senior
- C1/C2 obligatorio
- work authorization compleja
- entrevista muy técnica probable
- formulario largo o externo sin valor claro
- stack muy lejos

### REVIEW
- buen fit parcial
- salario raro
- idioma ambiguo
- dudas legales o de disponibilidad

---

## 9. MVP exacto por fases

## Fase 1 - Base funcional

### Objetivo
Tener el perfil, los CVs, la base de datos y el dashboard mínimo.

### Tareas
- crear proyecto base
- configurar DB
- crear tablas principales
- crear CRUD de perfil
- crear CRUD de CV variants
- crear dashboard mínimo
- guardar preferencias

### Entregable
El sistema ya conoce al usuario y sus CVs.

---

## Fase 2 - Scoring y decisión

### Objetivo
Que el sistema pueda leer vacantes y decidir si aplicar o no.

### Tareas
- normalizador de vacantes
- scoring engine
- reglas duras
- selector de CV
- banco de respuestas base
- pantalla de jobs con score y decisión

### Entregable
El sistema ya puede decir:
- apply
- skip
- review

---

## Fase 3 - Automatización de postulaciones

### Objetivo
Aplicar automáticamente en casos simples.

### Tareas
- integrar Playwright
- crear agente LinkedIn
- crear agente Get on Board
- implementar selección de CV
- implementar answer bank
- crear logger de intentos
- crear screenshots de errores

### Entregable
El sistema ya puede postular solo a vacantes simples.

---

## Fase 4 - Memoria y operación continua

### Objetivo
Hacerlo reutilizable, programable y medible.

### Tareas
- scheduler
- runs programables
- métricas por fuente
- métricas por tipo de puesto
- evitar duplicados
- historial de respuestas
- cola `needs_human`

### Entregable
El sistema ya puede operar por sesiones y aprender de lo que pasó antes.

---

## 10. Stack recomendado

### Frontend
- Next.js
- TypeScript
- Tailwind CSS

### Backend
- Next.js route handlers o FastAPI

### DB
- Supabase Postgres

### Automatización
- Playwright

### AI / razonamiento
- OpenAI API

### Auth
- simple auth local o Supabase Auth

### Storage
- Supabase Storage o local

---

## 11. Orden real de implementación

1. perfil + CVs + DB
2. dashboard mínimo
3. ingesta de jobs
4. scoring engine
5. selector de CV
6. LinkedIn apply flow
7. Get on Board apply flow
8. logs y screenshots
9. scheduler
10. métricas

---

## 12. Definición de éxito

El proyecto sirve si:
- ahorra tiempo real
- reduce postulaciones malas
- mejora el fit promedio
- aplica solo donde haya chances reales
- deja trazabilidad completa
- no expone al usuario a entrevistas absurdas

---

## 13. Instrucción para el agente

El agente debe avanzar siempre:
1. fase por fase
2. con entregables concretos
3. sin saltear base de datos ni logging
4. sin prometer autonomía total antes de tener memoria y control

El agente no debe improvisar features fuera del plan salvo que sean necesarias para completar la fase actual.
