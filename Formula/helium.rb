# Installs Helium with Homebrew:
#
#     brew tap bisher-almasri/helium https://github.com/Bisher-Almasri/helium
#     brew install helium
#
# It builds the compiler with itself, starting from the release that seed.txt names. That file has its checksum.
class Helium < Formula
  desc "Small programming language that compiles to native programs"
  homepage "https://github.com/Bisher-Almasri/helium"
  url "https://github.com/Bisher-Almasri/helium.git", tag: "v1.0"
  license "CC-BY-NC-4.0"
  head "https://github.com/Bisher-Almasri/helium.git", branch: "main"

  # It turns what Helium generates into programs. On macOS, Xcode's command line tools have it.
  on_linux do
    depends_on "llvm"
  end

  def install
    system "./package.sh", "build/helium-package"
    libexec.install Dir["build/helium-package/*"]
    bin.install_symlink libexec/"bin/helium"
  end

  test do
    (testpath/"hello.he").write <<~HELIUM
      use <std.string>
      println(string.to_upper("hello"))
    HELIUM
    assert_equal "HELLO\n", shell_output("#{bin}/helium run hello.he")
  end
end
