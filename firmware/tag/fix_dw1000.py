# The DW1000 library calls SPI.usingInterrupt(), which the ESP32's SPI does not have.
# This takes that one line out of the downloaded copy. Running it twice changes nothing.
import os
Import("env")

path = os.path.join(env.subst("$PROJECT_LIBDEPS_DIR"), env.subst("$PIOENV"), "DW1000", "src", "DW1000.cpp")
if os.path.isfile(path):
    with open(path) as f:
        text = f.read()
    line = "\tSPI.usingInterrupt(digitalPinToInterrupt(irq));"
    if line in text:
        with open(path, "w") as f:
            f.write(text.replace(line, "\t// " + line.strip()))
        print("fix_dw1000: took out SPI.usingInterrupt for the ESP32")
else:
    print("fix_dw1000: the DW1000 library was not found at " + path)
