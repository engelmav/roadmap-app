# AFD Roadmap Management App

A simple roadmap management tool for tracking epics, stories, and tasks with hierarchical organization.

## Features

- **Epics**: High-level features that group related stories
- **Stories**: User stories with acceptance criteria and business rules  
- **Tasks**: Technical implementation tasks within stories
- **Collapsible UI**: Accordion-style interface for organizing content
- **Status Tracking**: NOT_STARTED, IN_PROGRESS, COMPLETED for stories and tasks

## Quick Start

```bash
npm install
npm start
```

App runs on http://localhost:3001

## Database Schema

### Epics
```sql
CREATE TABLE epics (
  id TEXT PRIMARY KEY,           -- e.g., "E001"
  number INTEGER UNIQUE,         -- e.g., 1, 2, 3
  title TEXT NOT NULL,           -- Epic title
  description TEXT,              -- Epic description
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### Stories  
```sql
CREATE TABLE stories (
  id TEXT PRIMARY KEY,           -- e.g., "001", "002"
  name TEXT NOT NULL,            -- Story name
  status TEXT DEFAULT 'NOT_STARTED',
  user_story TEXT,               -- "As a [user], I want..."
  acceptance_criteria TEXT,      -- Markdown supported
  business_rules TEXT,           -- Markdown supported
  epic_id TEXT,                  -- Optional: links to epics.id
  priority INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (epic_id) REFERENCES epics (id)
);
```

### Tasks
```sql
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,           -- e.g., "001.1", "001.2"
  story_id TEXT,                 -- Links to stories.id
  name TEXT NOT NULL,            -- Task name
  status TEXT DEFAULT 'NOT_STARTED',
  requirements TEXT,             -- Technical requirements (Markdown)
  dependencies TEXT,             -- Task dependencies
  size TEXT,                     -- e.g., "2 files"
  files_to_modify TEXT,          -- Files to change (Markdown)
  status_tracking TEXT,          -- Progress notes (Markdown)
  commit_hash TEXT,              -- Git commit when completed
  notes TEXT,                    -- Additional notes (Markdown)
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (story_id) REFERENCES stories (id)
);
```

## API Endpoints

### Epics

**GET /api/epics**
```json
[
  {
    "id": "E001",
    "number": 1,
    "title": "User Management System",
    "description": "Complete user registration and authentication",
    "created_at": "2025-09-17 20:30:00"
  }
]
```

**POST /api/epics**
```json
{
  "id": "E001",
  "number": 1,
  "title": "User Management System", 
  "description": "Complete user registration and authentication"
}
```

### Stories

**GET /api/stories**
```json
[
  {
    "id": "001",
    "name": "Customer Registration",
    "status": "IN_PROGRESS",
    "user_story": "As a customer, I want to register...",
    "acceptance_criteria": "Given I am a new user...",
    "business_rules": "- Email must be unique",
    "epic_id": "E001",
    "epic_title": "User Management System",
    "epic_number": 1,
    "priority": 0,
    "created_at": "2025-09-17 20:30:00"
  }
]
```

**POST /api/stories**
```json
{
  "name": "Customer Registration",
  "epic_id": "E001",
  "user_story": "As a customer, I want to register...",
  "acceptance_criteria": "Given I am a new user...",
  "business_rules": "- Email must be unique"
}
```

### Tasks

**GET /api/tasks/:storyId**
```json
[
  {
    "id": "001.1",
    "story_id": "001",
    "name": "Create registration form",
    "status": "COMPLETED",
    "requirements": "Build React form with validation",
    "dependencies": "UI library setup",
    "size": "3 files",
    "files_to_modify": "- src/components/RegisterForm.jsx\n- src/api/auth.js",
    "status_tracking": "Form created, validation added",
    "commit_hash": "abc123",
    "notes": "Used Mantine UI components",
    "created_at": "2025-09-17 20:30:00"
  }
]
```

**POST /api/tasks**
```json
{
  "story_id": "001",
  "name": "Create registration form",
  "requirements": "Build React form with validation",
  "dependencies": "UI library setup",
  "size": "3 files",
  "files_to_modify": "- src/components/RegisterForm.jsx\n- src/api/auth.js",
  "notes": "Use Mantine UI components"
}
```

### Status Updates

**PUT /api/stories/:id/status**
```json
{ "status": "IN_PROGRESS" }
```

**PUT /api/tasks/:id**
```json
{ 
  "status": "COMPLETED",
  "commit_hash": "abc123"
}
```

### Current Work Tracking

**GET /api/current-work**
```json
{
  "current_story_id": "001",
  "current_task_id": "001.2",
  "updated_at": "2025-09-17 20:30:00"
}
```

**POST /api/current-work**
```json
{
  "story_id": "001",
  "task_id": "001.2"
}
```

**GET /api/dashboard**
```json
{
  "current_task": {
    "story_id": "001",
    "task_id": "001.2",
    "story_name": "Customer Registration",
    "task_name": "Add form validation"
  },
  "stats": {
    "total_stories": 10,
    "completed_stories": 3,
    "total_tasks": 25,
    "completed_tasks": 12
  }
}
```

## UI Structure

```
Epic 1: User Management System (collapsible)
├── Story 001: Customer Registration [IN_PROGRESS]
│   ├── Task 001.1: Create form [COMPLETED]
│   └── Task 001.2: Add validation [IN_PROGRESS]
└── Story 002: User Login [NOT_STARTED]

Epic 2: Appointment System (collapsible)
├── Story 003: Booking Interface [NOT_STARTED]

Independent Stories
├── Story 004: Bug Fix [COMPLETED]
└── Story 005: Performance Update [NOT_STARTED]
```

## Usage Tips

- **Epic Organization**: Stories can be assigned to epics or remain independent
- **Collapsible Interface**: Click epic/story headers to expand/collapse
- **Markdown Support**: Acceptance criteria, business rules, and task fields support Markdown
- **Status Tracking**: Use status buttons to update progress
- **Current Work**: Set current task to track what you're actively working on

## File Structure

```
roadmap-app/
├── server.js          # Express server with SQLite
├── public/
│   └── index.html     # Single-page UI
├── roadmap.db         # SQLite database
└── package.json
```
