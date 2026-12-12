import { describe, expect, it } from "vitest";
import { boundLines, MASKED_LINE } from "../learnExtract.js";
import { maskedByContext, maskSecretLines } from "../learnMask.js";

// Every secret here is invented. A row is one line judged alone.
const MASKED: Record<string, string[]> = {
  terraform: ['  password = "abc"', '  access_key = "AKIAIOSFODNN7EXAMPLE"', '  secret_key = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"', '  client_secret = "a1b2c3"',
    '  "DB_PASSWORD" = "hunter2"', 'variable "db_password" { default = "hunter2" }', '{ name = "DB_PASSWORD", value = "abcd" }'],
  python: ['PASSWORD = "hunter2"', "db_password: str = 'hunter2'", "conn = connect(password='hunter2')", 'os.environ["API_TOKEN"] = "abcd1234"', 'd = {"password": "hunter2"}',
    'requests.get(u, auth=("admin", "hunter2"))', 'password = os.getenv("DB_PASSWORD", "abcd")', 'password = os.environ.get("X") or "abcd"', 'TOKENS = ["abcd", "efgh"]'],
  java: ['private static final String PASSWORD = "hunter2";', 'ds.setPassword("hunter2");', 'props.put("password", "hunter2");', 'DriverManager.getConnection("jdbc:mysql://h/db", "root", "hunter2");', 'String password = "a" + "bcd";'],
  csharp: ['string cs = "Server=h;User Id=sa;Password=hunter2;";', 'string cs = "Server=h;Pwd=hunter2";', 'c = new NetworkCredential("u", "abcd")', '"AccountKey=abcd1234==;EndpointSuffix=x"'],
  php: ["define('DB_PASSWORD', 'hunter2');", "$password = 'hunter2';", "'password' => 'hunter2',", "new PDO($dsn, 'root', 'hunter2');", 'putenv("API_KEY=hunter2");', '$db["password"] = "abcd";'],
  go: ['password := "hunter2"', 'Password: "hunter2",', 'os.Setenv("API_KEY", "hunter2")', 'const apiKey string = "hunter2"', "token := `hunter2`"],
  shell: ["export TOKEN=abc", "DB_PASS=hunter2", 'export API_KEY="hunter2"', "mysql -u root -phunter2", "mysql --password=hunter2", "curl -u admin" + ":hunter2 http://x", 'curl -H "Authorization: Bearer abc123"',
    "PGPASSWORD=hunter2 psql", "mytool --token hunter2", "docker login -u me -p hunter2", "sshpass -p hunter2 ssh h", "kubectl create secret generic x --from-literal=password=abcd", 'psql "host=h user=u password=abcd"'],
  dockerfile: ["ENV DB_PASSWORD hunter2", "ENV DB_PASSWORD=hunter2", "ARG TOKEN=hunter2", "ENV A=1 SECRET_KEY=abc123 B=2", "    DB_PASSWORD=abcd \\", "RUN echo hunter2 | docker login --password-stdin"],
  sql: ["CREATE USER a IDENTIFIED BY 'hunter2';", "CREATE ROLE a WITH PASSWORD 'abcd';", "ALTER USER a IDENTIFIED WITH x BY 'hunter2';", "SET PASSWORD FOR a = PASSWORD('hunter2');", "CREATE LOGIN a WITH PASSWORD = 'hunter2';",
    "INSERT INTO users (login, password) VALUES ('a', 'abcd');"],
  url: ['db = "postgres://u:hunter2@h/db"', "redis://:hunter2@h:6379", "https://h/x?api_key=hunter2", "https://h/x?sig=1&token=abc12345", "git clone https://ghtokenabcd@github.com/x"],
  powershell: ['$password = "hunter2"', 'ConvertTo-SecureString "hunter2" -AsPlainText -Force', '$env:API_TOKEN = "hunter2"', 'Connect -Password "hunter2"'],
  ruby: ["config.password = 'hunter2'", 'password: "hunter2"', 'ENV["TOKEN"] = "hunter2"', ':password => "hunter2",', "http.basic_auth 'u', 'hunter2'"],
  "rust, swift, kotlin, dart": ['let api_key: &str = "hunter2";', '.password("hunter2")', 'env::set_var("API_KEY", "hunter2");', 'let password: String = "hunter2"', 'val password = "hunter2"', "const apiKey = 'hunter2';"],
  "c, c++": ['#define DB_PASSWORD "hunter2"', 'char password[16] = "hunter2";', 'std::string password{"hunter2"};'],
  "js, html, vue": ['apiKey: "hunter2"', 'headers: { Authorization: "Basic YWRtaW46aHVu" }', 'password: process.env.PW || "abcd",', '<input type="password" value="hunter2">', '<meta name="api-key" content="hunter2">', '<Login password="hunter2" />'],
  "key formats": ["ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789", "AIzaSyA-abcdefghijklmnopqrstuvwxyz01234", "xoxb-" + "123456789012-abcdefghijkl", "glpat-" + "abcdefghij1234567890", "AKIAIOSFODNN7EXAMPLE",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefghijk", 'x = "aB3dE5fG7hJ9kL1mN3pQ5rS7"'],
};
const CLEAR = ["const token = getToken();", 'if (password === "") {', 'passwordField = "text"', "max_tokens = 100", "  return password;", "def check(password: str) -> bool:", "ENV NODE_ENV=production",
  'password = os.environ["DB_PASSWORD"]', 'password := os.Getenv("DB_PASSWORD")', "SELECT password FROM users;", '<input type="password" name="password">', 'resource "aws_db_instance" "db" {', "connect(user=user, password=password)",
  'tags = { Name = "web" }', "tokens.map(token => {", 'echo "export TOKEN=$TOKEN"'];

describe("secrets of the languages the learn mode explains", () => {
  it.each(Object.entries(MASKED))("%s: every line is masked whole", (_lang, lines) => {
    for (const line of lines) expect(boundLines([line]), line).toEqual([MASKED_LINE]);
  });

  it("ordinary code stays readable", () => {
    for (const line of CLEAR) expect(boundLines([line]), line).toEqual([line]);
  });

  const block = (lines: string[]) => maskSecretLines(lines).map((l, n) => (l === MASKED_LINE ? n : -1)).filter((n) => n >= 0);
  it("a secret is hidden by the lines around it", () => {
    expect(block(['variable "db_password" {', "  type = string", '  default = "hunter2"', "}", 'x = "y"'])).toEqual([2]);
    expect(block(['variable "db_passwords" {', "  default = {", '    a = "one"', "  }", "}", 'x = "y"'])).toEqual([1, 2, 3]);
    expect(block(["password = <<-EOF", "  hunter", "EOF", "x = 1"])).toEqual([1, 2]);
    expect(block(['SECRET = """', "hunter", '"""', "x = 1"])).toEqual([0, 1, 2]);
    expect(block(["password =", '    "hunter"', "x = 1"])).toEqual([1]);
    expect(block(["passwords = [", '  "one",', '  "two",', "]", "x = 1"])).toEqual([1, 2, 3]);
    expect(block(["env {", '  name  = "DB_PASSWORD"', '  value = "hunter"', "}"])).toEqual([2]);
    expect(block(["INSERT INTO users (login, password) VALUES", "  ('a', 'one'),", "  ('b', 'two');", "SELECT 1;"])).toEqual([1, 2]);
    expect(block(["cat > conf <<EOF", "DB_PASS=hunter2", "user=me", "EOF"])).toEqual([1]);
    expect(block(["key = <<EOF", "-----BEGIN RSA PRIVATE " + "KEY-----", "MIIE", "-----END RSA PRIVATE " + "KEY-----", "EOF"])).toEqual([1, 2, 3]);
  });

  it("known limits: a secret that nothing names stays visible", () => {
    const seen = ['x = "hunter2"', "KEY=hunter2", 'const s = "AKIA" + "IOSFODNN7EXAMPLE"', "INSERT INTO users VALUES ('a', 'hunter2');"];
    expect(boundLines(seen)).toEqual(seen);
  });

  it("stays linear on long and hostile lines", () => {
    const hostile = ["password,", "password=", '"password":', "ENV _KEY ", "password : a", "curl -u ", "name = \"password ", "(password", "-p mysql ", "new PDO( , '", "http://a:", "password = + "].map((p) => p.repeat(2_000 / p.length + 1).slice(0, 2_000));
    const t = performance.now();
    for (const line of hostile) boundLines(Array<string>(25).fill(line));
    maskedByContext(Array<string>(5_000).fill("  const value = compute(password, 12);"));
    expect(performance.now() - t).toBeLessThan(2_000);
  });
});

describe("forms found by a second attack", () => {
  it.each([
    'motDePasse = "hunter2"', 'const mot_de_passe = "hunter2"', 'login("admin", "hunter2")', 'db.connect("localhost", "root", "hunter2")',
    'var c = new Credentials("admin", "hunter2");', "redis-cli -h db -a hunter2", 'url = "https://x.blob.core.windows.net/c?sv=2020&sig=abcdEFGH1234%3D"',
    'hashed = "$2b$12$abcdefghijklmnopqrstuv"', 'mnemonic = "apple banana cherry dog"',
  ])("masks %s", (line) => { expect(maskSecretLines([line])).toEqual([MASKED_LINE]); });

  it.each(['button.connect("click", handler)', "app.login(user)", 'signal.connect("changed", "on")'.replace(', "on"', ", on"), "const seed = 42", 'fetch("/api?sort=asc")'])(
    "leaves %s", (line) => { expect(maskSecretLines([line])).toEqual([line]); });

  it("masks the default of a variable declared sensitive, before or after it, and nothing of the next one", () => {
    const M = MASKED_LINE;
    expect(maskSecretLines(['variable "x" {', "  sensitive = true", '  default   = "hunter2"', "}", 'variable "region" {', '  default = "eu"', "}"]))
      .toEqual(['variable "x" {', "  sensitive = true", M, "}", 'variable "region" {', '  default = "eu"', "}"]);
    expect(maskSecretLines(['variable "x" {', '  default   = "hunter2"', "  sensitive = true", "}"])[1]).toBe(M);
  });

  it("masks a secret given as a whole map", () => {
    expect(maskSecretLines(["secret_string = jsonencode({", '  username = "a"', '  value = "hunter2"', "})", "x = 1"]).slice(1))
      .toEqual([MASKED_LINE, MASKED_LINE, MASKED_LINE, "x = 1"]);
  });
});
