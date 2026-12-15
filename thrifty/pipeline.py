"""Run the whole pipeline in order.

    uv run python -m thrifty.pipeline            # everything (about 45 min, mostly simulations)
    uv run python -m thrifty.pipeline --fast     # skip the head-to-head simulations
"""
import subprocess
import sys

STEPS = [
    ["thrifty.data"], ["thrifty.winmodel"], ["thrifty.transitions"],
    ["thrifty.solver", "--delta=0"], ["thrifty.solver", "--delta=-0.16"], ["thrifty.solver", "--delta=0.16"],
    ["thrifty.habits"], ["thrifty.audit"], ["thrifty.findings"], ["thrifty.validate"],
    ["thrifty.experiments"], ["thrifty.export"], ["thrifty.quiz"], ["thrifty.pros"], ["thrifty.fixture"],
]


def main() -> None:
    fast = "--fast" in sys.argv
    for step in STEPS:
        if fast and step[0] == "thrifty.experiments":
            continue
        print(f"== {' '.join(step)}", flush=True)
        subprocess.run([sys.executable, "-m", *step], check=True)


if __name__ == "__main__":
    main()
