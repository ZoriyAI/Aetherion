import java.nio.file.*;
import java.util.*;
import org.jetbrains.kotlin.cli.jvm.compiler.*;
import org.jetbrains.kotlin.config.CompilerConfiguration;
import org.jetbrains.kotlin.com.intellij.openapi.util.Disposer;
import org.jetbrains.kotlin.psi.*;
import org.jetbrains.org.objectweb.asm.*;

/** Source-authoritative declaration inventory enriched by existing JVM class files. */
public class TypeInventory {
    private static final Set<String> compiled = new HashSet<>();
    private static final Map<String, Entry> entries = new TreeMap<>();
    private static final Map<String, String> jvmNames = new HashMap<>();
    private record Entry(String module, String name, String file, int line, String kind,
                         String summary, Set<String> supers, Set<String> fields, Set<String> tests) {}

    public static void main(String[] args) throws Exception {
        if (args.length < 2 || !Path.of(args[0]).isAbsolute())
            throw new IllegalArgumentException("Usage: TypeInventory.java ABSOLUTE_ROOT MODULE...");
        Path root = Path.of(args[0]).normalize();
        var disposable = Disposer.newDisposable();
        try {
            var environment = KotlinCoreEnvironment.createForProduction(disposable,
                new CompilerConfiguration(), EnvironmentConfigFiles.JVM_CONFIG_FILES);
            var factory = new KtPsiFactory(environment.getProject(), false);
            for (String module : Arrays.copyOfRange(args, 1, args.length)) {
                Path sources = root.resolve(module).resolve("src/main/kotlin");
                if (!Files.isDirectory(sources)) throw new IllegalArgumentException("Missing sources: " + sources);
                try (var files = Files.walk(sources)) {
                    for (Path path : files.filter(p -> p.toString().endsWith(".kt")).sorted().toList()) {
                        String text = Files.readString(path);
                        KtFile file = factory.createFile(path.getFileName().toString(), text);
                        declarations(file.getDeclarations(), module, root.relativize(path).toString(),
                            text, file.getPackageFqName().asString(), "", "");
                    }
                }
            }
            for (String module : Arrays.copyOfRange(args, 1, args.length))
                for (String set : List.of("main", "test")) {
                    Path classes = root.resolve(module).resolve("build/classes/kotlin/" + set);
                    if (!Files.isDirectory(classes)) throw new IllegalArgumentException("Missing classes: " + classes);
                    try (var files = Files.walk(classes)) {
                        for (Path path : files.filter(p -> p.toString().endsWith(".class")).sorted().toList())
                            inspect(Files.readAllBytes(path), set.equals("test"));
                    }
                }
            if (!compiled.containsAll(entries.keySet())) {
                var missing = new TreeSet<>(entries.keySet());
                missing.removeAll(compiled);
                throw new IllegalStateException("No matching JVM class for " + missing);
            }
            for (Entry e : entries.values()) System.out.println(String.join("\t", safe(e.module),
                safe(e.name), safe(e.file), Integer.toString(e.line), safe(e.kind), safe(e.summary),
                csv(e.supers), csv(e.fields), csv(e.tests)));
        } finally { Disposer.dispose(disposable); }
    }

    private static void declarations(List<KtDeclaration> declarations, String module, String file,
                                     String text, String pkg, String parent, String binaryParent) {
        for (KtDeclaration declaration : declarations) {
            if (declaration instanceof KtNamedFunction fn && fn.getFqName() != null) {
                var comment = fn.getDocComment();
                String body = comment == null ? "" : comment.getDefaultSection().getContent();
                System.out.println(String.join("\t", "@fun", safe(fn.getFqName().asString()), safe(body)));
            }
            if (!(declaration instanceof KtClassOrObject type) || type instanceof KtEnumEntry || type.isLocal()) continue;
            String name = type.getName();
            if (name == null) continue;
            String nested = parent.isEmpty() ? name : parent + "." + name;
            String binary = binaryParent.isEmpty() ? name : binaryParent + "$" + name;
            String fqn = pkg.isEmpty() ? nested : pkg + "." + nested;
            String jvm = (pkg.isEmpty() ? "" : pkg.replace('.', '/') + "/") + binary;
            String kind = type instanceof KtObjectDeclaration ? "object" : "class";
            if (type instanceof KtClass klass) {
                if (klass.isInterface()) kind = "interface";
                else if (klass.isEnum()) kind = "enum";
                else if (klass.isAnnotation()) kind = "annotation";
                else if (klass.isData()) kind = "data class";
            }
            var doc = type.getDocComment();
            String summary = doc == null ? "" : doc.getDefaultSection().getContent().strip();
            int line = 1;
            for (int i = 0; i < type.getTextOffset(); i++) if (text.charAt(i) == '\n') line++;
            Entry entry = new Entry(module, fqn, file.replace('\\', '/'), line, kind, summary,
                new TreeSet<>(), new TreeSet<>(), new TreeSet<>());
            if (entries.putIfAbsent(fqn, entry) != null) throw new IllegalStateException("Duplicate declaration: " + fqn);
            jvmNames.put(jvm, fqn);
            declarations(type.getDeclarations(), module, file, text, pkg, nested, binary);
        }
    }

    private static void inspect(byte[] bytes, boolean test) {
        ClassReader reader = new ClassReader(bytes);
        Entry entry = entries.get(jvmNames.getOrDefault(reader.getClassName(), ""));
        if (!test && entry != null) compiled.add(entry.name);
        String testName = reader.getClassName().split("\\$", 2)[0].replace('/', '.');
        Set<String> references = new TreeSet<>();
        reader.accept(new ClassVisitor(Opcodes.ASM9) {
            private void reference(String internal) { if (internal != null) references.add(internal); }
            private void descriptor(String descriptor) {
                if (descriptor == null) return;
                Type type = Type.getType(descriptor);
                types(type);
            }
            private void types(Type type) {
                if (type.getSort() == Type.OBJECT) reference(type.getInternalName());
                else if (type.getSort() == Type.ARRAY) types(type.getElementType());
                else if (type.getSort() == Type.METHOD) {
                    types(type.getReturnType());
                    for (Type argument : type.getArgumentTypes()) types(argument);
                }
            }
            private void constant(Object value) {
                if (value instanceof Type type) types(type);
                else if (value instanceof Handle handle) { reference(handle.getOwner()); descriptor(handle.getDesc()); }
                else if (value instanceof ConstantDynamic dynamic) {
                    descriptor(dynamic.getDescriptor()); constant(dynamic.getBootstrapMethod());
                    for (int i = 0; i < dynamic.getBootstrapMethodArgumentCount(); i++) constant(dynamic.getBootstrapMethodArgument(i));
                }
            }
            @Override public void visit(int version, int access, String name, String signature, String superName, String[] interfaces) {
                reference(superName);
                for (String iface : interfaces) reference(iface);
                if (!test && entry != null) {
                    if (superName != null && !superName.equals("java/lang/Object")) entry.supers.add(display(superName));
                    for (String iface : interfaces) entry.supers.add(display(iface));
                }
            }
            @Override public FieldVisitor visitField(int access, String name, String desc, String signature, Object value) {
                descriptor(desc);
                if (!test && entry != null && (access & (Opcodes.ACC_SYNTHETIC | Opcodes.ACC_STATIC)) == 0) {
                    Type type = Type.getType(desc);
                    if (type.getSort() == Type.ARRAY) type = type.getElementType();
                    if (type.getSort() == Type.OBJECT && jvmNames.containsKey(type.getInternalName()))
                        entry.fields.add(display(type.getInternalName()));
                }
                return null;
            }
            @Override public MethodVisitor visitMethod(int access, String name, String desc, String signature, String[] exceptions) {
                descriptor(desc);
                if (exceptions != null) for (String exception : exceptions) reference(exception);
                if (!test) return null;
                return new MethodVisitor(Opcodes.ASM9) {
                    @Override public void visitTypeInsn(int opcode, String type) {
                        if (type.startsWith("[")) descriptor(type); else reference(type);
                    }
                    @Override public void visitFieldInsn(int opcode, String owner, String name, String desc) {
                        reference(owner); descriptor(desc);
                    }
                    @Override public void visitMethodInsn(int opcode, String owner, String name, String desc, boolean iface) {
                        reference(owner); descriptor(desc);
                    }
                    @Override public void visitInvokeDynamicInsn(String name, String desc, Handle bootstrap, Object... args) {
                        descriptor(desc); constant(bootstrap); for (Object value : args) constant(value);
                    }
                    @Override public void visitLdcInsn(Object value) { constant(value); }
                    @Override public void visitMultiANewArrayInsn(String desc, int dimensions) { descriptor(desc); }
                    @Override public void visitTryCatchBlock(Label start, Label end, Label handler, String type) { reference(type); }
                };
            }
        }, ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
        if (test) for (String reference : references) {
            Entry target = entries.get(jvmNames.getOrDefault(reference, ""));
            if (target != null) target.tests.add(testName);
        }
    }
    private static String display(String internal) { return jvmNames.getOrDefault(internal, internal.replace('/', '.').replace('$', '.')); }
    private static String safe(String value) { return value.replaceAll("[\\t\\r\\n]+", " ").strip(); }
    private static String csv(Set<String> values) { return values.stream().map(TypeInventory::safe).sorted().collect(java.util.stream.Collectors.joining(",")); }
}
