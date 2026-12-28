FROM python:3.12-slim

WORKDIR /opt/vexai
COPY vexai ./vexai
COPY examples ./examples
COPY pyproject.toml README.md LICENSE NOTICE ./

EXPOSE 8787
ENTRYPOINT ["python", "-m", "vexai"]
CMD ["serve", "--host", "0.0.0.0", "--port", "8787"]
