"""Execute one registered analysis in an isolated interpreter."""

import json
import re
import runpy
import sys
from pathlib import Path


def run(name: str) -> None:
    if re.fullmatch(r"f[0-9]{2}", name) is None:
        raise ValueError("Unrecognized module")
    fn = runpy.run_path(str(Path(__file__).with_name(name + ".py")))["estimate"]
    data = json.load(sys.stdin)
    try:
        result = fn(data)
        output = json.dumps({"result": result}, allow_nan=False, separators=(",", ":"))
    except ValueError as error:
        # A study may expose a constant diagnostic, never a traceback or input.
        message = str(error)
        if not message.startswith("Study: "):
            message = "The study is outside the supported numerical range."
        output = json.dumps({"invalid": message})
    except ArithmeticError:
        output = json.dumps({"invalid": "The study is numerically unstable."})
    print(output)


if __name__ == "__main__":
    run(sys.argv[1])
