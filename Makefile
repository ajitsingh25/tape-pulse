SHELL := /bin/bash
.PHONY: help backend-start backend-stop backend-restart backend-status backend-logs frontend-start frontend-stop frontend-restart frontend-status frontend-logs start stop restart status logs

APP := watcher-guru
BACKEND_PORT := 8004
FRONTEND_PORT := 5177
RUN_DIR := .run
LOG_DIR := logs
BACKEND_PID := $(RUN_DIR)/backend.pid
FRONTEND_PID := $(RUN_DIR)/frontend.pid
BACKEND_LOG := $(LOG_DIR)/backend.log
FRONTEND_LOG := $(LOG_DIR)/frontend.log

help:
	@echo ""
	@echo "  Watcher Guru Terminal"
	@echo "    make backend-start   # FastAPI :$(BACKEND_PORT)"
	@echo "    make frontend-start  # Vite React :$(FRONTEND_PORT)"
	@echo "    make start           # both"
	@echo "    make stop            # both"
	@echo "    make status          # both"
	@echo ""

define _ensure_dirs
	@mkdir -p $(RUN_DIR) $(LOG_DIR)
endef

backend-start:
	$(call _ensure_dirs)
	@if [ -f $(BACKEND_PID) ] && kill -0 $$(cat $(BACKEND_PID)) 2>/dev/null; then echo "backend already running (pid $$(cat $(BACKEND_PID)))"; else \
		echo "starting backend :$(BACKEND_PORT) -> $(BACKEND_LOG)"; \
		nohup ./.venv/bin/uvicorn api.main:app --host 127.0.0.1 --port $(BACKEND_PORT) > $(BACKEND_LOG) 2>&1 & echo $$! > $(BACKEND_PID); \
		sleep 2; if kill -0 $$(cat $(BACKEND_PID)) 2>/dev/null; then echo "backend started (pid $$(cat $(BACKEND_PID)))"; else echo "backend failed — see $(BACKEND_LOG)"; tail -n 20 $(BACKEND_LOG); exit 1; fi; fi

backend-stop:
	@if [ -f $(BACKEND_PID) ]; then PID=$$(cat $(BACKEND_PID)); if kill -0 $$PID 2>/dev/null; then echo "stopping backend (pid $$PID)"; kill $$PID; sleep 1; fi; rm -f $(BACKEND_PID); echo "backend stopped"; else pkill -f "uvicorn api.main:app.*$(BACKEND_PORT)" 2>/dev/null || true; echo "backend not running"; fi

backend-restart: backend-stop backend-start

backend-status:
	@if [ -f $(BACKEND_PID) ] && kill -0 $$(cat $(BACKEND_PID)) 2>/dev/null; then echo "backend  running (pid $$(cat $(BACKEND_PID))) :$(BACKEND_PORT)"; else echo "backend  stopped"; fi
	@curl -sf http://127.0.0.1:$(BACKEND_PORT)/api/health >/dev/null 2>&1 && echo "  health: ok" || echo "  health: no response"

backend-logs:
	@tail -n 80 -f $(BACKEND_LOG) 2>/dev/null || echo "no log yet at $(BACKEND_LOG)"

frontend-start:
	$(call _ensure_dirs)
	@if [ -f $(FRONTEND_PID) ] && kill -0 $$(cat $(FRONTEND_PID)) 2>/dev/null; then echo "frontend already running (pid $$(cat $(FRONTEND_PID)))"; else \
		echo "starting frontend :$(FRONTEND_PORT) -> $(FRONTEND_LOG)"; \
		nohup npm --prefix web run dev -- --host 127.0.0.1 --port $(FRONTEND_PORT) > $(FRONTEND_LOG) 2>&1 & echo $$! > $(FRONTEND_PID); \
		sleep 2; if kill -0 $$(cat $(FRONTEND_PID)) 2>/dev/null; then echo "frontend started (pid $$(cat $(FRONTEND_PID)))"; else echo "frontend failed — see $(FRONTEND_LOG)"; tail -n 20 $(FRONTEND_LOG); exit 1; fi; fi

frontend-stop:
	@if [ -f $(FRONTEND_PID) ]; then PID=$$(cat $(FRONTEND_PID)); if kill -0 $$PID 2>/dev/null; then echo "stopping frontend (pid $$PID)"; kill $$PID; sleep 1; fi; rm -f $(FRONTEND_PID); echo "frontend stopped"; else pkill -f "vite.*$(FRONTEND_PORT)" 2>/dev/null || true; echo "frontend not running"; fi

frontend-restart: frontend-stop frontend-start

frontend-status:
	@if [ -f $(FRONTEND_PID) ] && kill -0 $$(cat $(FRONTEND_PID)) 2>/dev/null; then echo "frontend running (pid $$(cat $(FRONTEND_PID))) :$(FRONTEND_PORT)"; else echo "frontend stopped"; fi
	@curl -sf http://127.0.0.1:$(FRONTEND_PORT)/ >/dev/null 2>&1 && echo "  health: ok" || echo "  health: no response"

frontend-logs:
	@tail -n 80 -f $(FRONTEND_LOG) 2>/dev/null || echo "no log yet at $(FRONTEND_LOG)"

start: backend-start frontend-start
	@echo "all up — backend :$(BACKEND_PORT), frontend http://127.0.0.1:$(FRONTEND_PORT)/"

stop: frontend-stop backend-stop
	@echo "all stopped"

restart: stop start

status: backend-status frontend-status

logs:
	@echo "=== backend ==="; tail -n 20 $(BACKEND_LOG) 2>/dev/null || echo "(no backend log)"; echo ""; echo "=== frontend ==="; tail -n 20 $(FRONTEND_LOG) 2>/dev/null || echo "(no frontend log)"
