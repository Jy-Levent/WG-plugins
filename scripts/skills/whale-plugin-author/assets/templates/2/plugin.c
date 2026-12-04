__attribute__((import_module("whale_plugin"),import_name("input_size"))) extern int input_size(void);
__attribute__((import_module("whale_plugin"),import_name("input_byte"))) extern int input_byte(int);
__attribute__((import_module("whale_plugin"),import_name("output_byte"))) extern void output_byte(int);
__attribute__((export_name("run"))) int run(void){
for(int i=0;i<input_size();i++) output_byte(input_byte(i)); return 0;
}
