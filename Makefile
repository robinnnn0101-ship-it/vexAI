.PHONY: test serve bench chat

test:
	python3 -m unittest discover -s tests -t . -v

serve:
	python3 -m vexai serve

bench:
	python3 -m vexai bench

chat:
	python3 -m vexai chat "ping"
