__attribute__((import_module("whale_plugin"),import_name("input_size"))) extern int input_size(void);
__attribute__((import_module("whale_plugin"),import_name("input_byte"))) extern int input_byte(int);
__attribute__((export_name("run"))) int run(void){
return input_size();
}
