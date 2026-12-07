set -eu
dir="${SRCROOT}"
repo=""
while [ "$dir" != "/" ]; do
  if [ -f "${dir}/stripe-react-native.podspec" ]; then
    repo="$dir"
    break
  fi
  dir="$(dirname "$dir")"
done
if [ -z "$repo" ]; then
  echo "stripe-react-native.podspec not found from ${SRCROOT}" >&2
  exit 1
fi
out_dir="${repo}/ios/build"
mkdir -p "$out_dir"
stdout_file="${out_dir}/platform-floor-podspec.stdout"
stderr_file="${out_dir}/platform-floor-podspec.stderr"
result_file="${out_dir}/platform-floor-podspec.txt"
set +e
(
  cd "$repo"
  /usr/bin/ruby -e 'ENV["RCT_NEW_ARCH_ENABLED"] = "0"; load "stripe-react-native.podspec"'
) >"$stdout_file" 2>"$stderr_file"
status=$?
set -e
if [ "$status" -eq 0 ]; then
  echo "podspec loaded with the new architecture disabled" >&2
  exit 1
fi
message="stripe-react-native requires the React Native new architecture. Use RCT_NEW_ARCH_ENABLED=1 in your Podfile."
if ! grep -F "$message" "$stderr_file" >/dev/null; then
  echo "missing new-architecture failure from podspec" >&2
  cat "$stderr_file" >&2
  exit 1
fi
{
  echo "status=${status}"
  cat "$stderr_file"
} > "$result_file"
