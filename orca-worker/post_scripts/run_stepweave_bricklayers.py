#!/usr/bin/env python3
import sys
import traceback
import stepweave_bricklayers

if __name__ == "__main__":
    try:
        stepweave_bricklayers.main()
    except Exception:
        tb = traceback.format_exc()
        print("\n💥 Unexpected runtime error!\n", file=sys.stderr)
        print(tb, file=sys.stderr)
        sys.exit(1)
