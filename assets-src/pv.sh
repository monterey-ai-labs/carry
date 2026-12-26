#!/bin/zsh
# usage: pv.sh name elev azim fill [engine]  -> previews/name.png from glb/name.glb
B=/opt/homebrew/bin/blender; G=~/carry-golf/public/assets/glb
/opt/homebrew/bin/blender -b --python ~/carry-golf/assets-src/prev.py -- $G/$1.glb ${OUTP:-~/carry-golf/assets-src/previews}/${TAG:-$1}.png $2 $3 $4 ${5:-EEVEE} 2>&1 | grep -iE 'Traceback|Error' | head -3
