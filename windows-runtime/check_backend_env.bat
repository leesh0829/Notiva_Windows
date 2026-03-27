@echo off
set PYTHON_EXE=%~dp0.venv\Scripts\python.exe
"%PYTHON_EXE%" -c "import fastapi,sqlalchemy,pydantic_settings; print('backend-deps-ok')"
