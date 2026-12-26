#!/bin/bash
# Ruby fixtures for the core pod. The embed check needs a Darwin library.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
ruby "$here/umbrella_podspec.test.rb"
ruby "$here/stripe_spm_embed.test.rb"
BUNDLE_GEMFILE="$here/../../example/Gemfile" bundle install
BUNDLE_GEMFILE="$here/../../example/Gemfile" bundle exec ruby "$here/stripe_spm_onramp_trait_test.rb"
bash "$here/core-podspec-new-arch.sh"
