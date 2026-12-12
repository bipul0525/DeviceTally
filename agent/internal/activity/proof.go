package activity

import (
	"strings"

	"devicetally/agent/internal/shell"
)

// testers are the programs that run tests: always (nil), or when one of these words is among
// their arguments ("test" also covers npm run test:unit).
var testers = map[string][]string{
	"npm": {"test"}, "pnpm": {"test"}, "yarn": {"test"}, "bun": {"test"},
	"vitest": nil, "jest": nil, "mocha": nil, "playwright": {"test"},
	"pytest": nil, "tox": nil, "python": {"pytest", "unittest"}, "python3": {"pytest", "unittest"},
	"go": {"test"}, "cargo": {"test", "nextest"},
	"mvn": {"test", "verify"}, "mvnw": {"test", "verify"}, "gradle": {"test", "check"}, "gradlew": {"test", "check"},
	"rspec": nil, "rails": {"test"}, "phpunit": nil, "dotnet": {"test"}, "swift": {"test"}, "xcodebuild": {"test"},
	"deno": {"test"}, "ctest": nil, "make": {"test", "check"},
}

// launchers start another program, named after them: npx vitest, pnpm exec jest, uv run pytest.
var launchers = map[string]bool{"npx": true, "bunx": true, "npm": true, "pnpm": true, "yarn": true, "bun": true, "uv": true, "poetry": true, "bundle": true}

// runsTests reports whether a command's words (variables and wrappers stripped) run tests.
func runsTests(words []string) bool {
	for range 2 { // the program itself, then the one a launcher starts
		if len(words) == 0 {
			return false
		}
		name := shell.Base(words[0])
		if args, ok := testers[name]; ok {
			if args == nil {
				return true
			}
			for _, w := range words[1:] {
				for _, a := range args {
					if w == a || strings.HasPrefix(w, a+":") {
						return true
					}
				}
			}
		}
		if !launchers[name] {
			return false
		}
		words = words[1:]
		if len(words) > 0 && (words[0] == "exec" || words[0] == "run" || words[0] == "dlx") {
			words = words[1:]
		}
	}
	return false
}

// testCommand is the part of a command line that runs tests, cut to 60 characters ("": none does).
func testCommand(line string) string {
	for _, c := range shell.Split(line) {
		if words := shell.Strip(c.Words); runsTests(words) {
			return short(strings.Join(words, " "), 60)
		}
	}
	return ""
}

// testFile reports whether a path looks like a test: in a test folder, or named like one.
func testFile(path string) bool {
	path = "/" + strings.ReplaceAll(path, `\`, "/")
	for _, dir := range []string{"/test/", "/tests/", "__tests__", "/spec/"} {
		if strings.Contains(path, dir) {
			return true
		}
	}
	name := base(path)
	return strings.Contains(name, "_test.") || strings.Contains(name, ".test.") || strings.Contains(name, ".spec.") ||
		(strings.HasPrefix(name, "test_") && strings.HasSuffix(name, ".py"))
}
